import React, { useState, useEffect, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInAnonymously, 
  onAuthStateChanged
} from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  addDoc, 
  onSnapshot, 
  doc, 
  updateDoc, 
  deleteDoc, 
  serverTimestamp, 
  query 
} from 'firebase/firestore';
import { 
  Search, Plus, MapPin, FileText, Trash2, Printer, CheckCircle, 
  Beaker, History, Link as LinkIcon, Image as ImageIcon, Upload, 
  Layers, CornerDownRight, Briefcase, AlertTriangle, Settings
} from 'lucide-react';

// ==================================================================
//  [설정 구역] 여기에 본인의 Firebase 키를 입력하세요!
// ==================================================================
const firebaseConfig = {
  apiKey: "AIzaSyBeABokLAMwq0SmEyq3xYZxp2F_ftNSUqs",
  authDomain: "kigam-lab-sms.firebaseapp.com",
  projectId: "kigam-lab-sms",
  storageBucket: "kigam-lab-sms.firebasestorage.app",
  messagingSenderId: "438998724396",
  appId: "1:438998724396:web:fc848dc7bfb47ca4464689",
  measurementId: "G-V48D1Z5MMZ"
};

// 사용할 데이터 저장 경로 이름 (원하는 대로 변경 가능)
const APP_ID = "my-lab-v1"; 

// ==================================================================
//  앱 초기화 (수정 불필요)
// ==================================================================
let app, auth, db;
try {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
} catch (error) {
  console.error("Firebase 초기화 오류:", error);
}

// 이미지 리사이징 함수
const resizeImage = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const MAX_SIZE = 1024;
        if (width > height) {
          if (width > MAX_SIZE) { height *= MAX_SIZE / width; width = MAX_SIZE; }
        } else {
          if (height > MAX_SIZE) { width *= MAX_SIZE / height; height = MAX_SIZE; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });
};

// ==================================================================
//  메인 App 컴포넌트
// ==================================================================
export default function App() {
  const [user, setUser] = useState(null);
  const [samples, setSamples] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('list'); // 'list', 'add', 'detail'
  const [selectedSample, setSelectedSample] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [permissionError, setPermissionError] = useState(false);
  
  const [formData, setFormData] = useState({
    type: 'solo', parentId: '', parentName: '', name: '', projectName: '',
    location: '', researcher: '', manufacturer: '', description: '',
    collectionDate: new Date().toISOString().split('T')[0], photo: null
  });

  // 1. 로그인
  useEffect(() => {
    if (!auth) return;
    signInAnonymously(auth).catch((error) => {
      console.error("로그인 실패:", error);
      alert("로그인 오류: Firebase Console에서 '익명' 로그인이 켜져 있는지 확인하세요.\n" + error.message);
    });
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  // 2. 데이터 로딩
  useEffect(() => {
    if (!user || !db) return;
    
    // 로컬 앱용 경로: artifacts/my-lab-v1/public/data/samples
    const q = query(collection(db, 'artifacts', APP_ID, 'public', 'data', 'samples'));
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const loadedSamples = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setSamples(loadedSamples);
      setLoading(false);
      setPermissionError(false);
    }, (error) => {
      console.error("데이터 로드 실패:", error);
      if (error.code === 'permission-denied') setPermissionError(true);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [user]);

  // 트리 구조 로직
  const treeData = useMemo(() => {
    if (searchTerm) {
      return samples.filter(s => 
        s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.id.includes(searchTerm) ||
        s.projectName?.toLowerCase().includes(searchTerm.toLowerCase())
      ).map(item => ({ ...item, depth: 0 }));
    }
    const sampleMap = {};
    const roots = [];
    samples.forEach(s => { sampleMap[s.id] = { ...s, children: [] }; });
    samples.forEach(s => {
      if (s.type === 'linked' && s.parentId && sampleMap[s.parentId]) {
        sampleMap[s.parentId].children.push(sampleMap[s.id]);
      } else {
        roots.push(sampleMap[s.id]);
      }
    });
    const sortByDate = (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
    roots.sort(sortByDate);
    const flattened = [];
    const traverse = (node, depth) => {
      flattened.push({ ...node, depth });
      if (node.children) {
        node.children.sort(sortByDate);
        node.children.forEach(child => traverse(child, depth + 1));
      }
    };
    roots.forEach(root => traverse(root, 0));
    return flattened;
  }, [samples, searchTerm]);

  // 핸들러
  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 5*1024*1024) return alert("5MB 이하만 가능합니다.");
      try { const resized = await resizeImage(file); setFormData({...formData, photo: resized}); } catch(e){}
    }
  };

  const handleAddSample = async (e) => {
    e.preventDefault();
    if (!user) return;
    if (formData.type === 'linked' && !formData.parentId) return alert("부모 시료를 선택하세요.");
    try {
      await addDoc(collection(db, 'artifacts', APP_ID, 'public', 'data', 'samples'), {
        ...formData, createdAt: serverTimestamp(), status: '보관중', 
        history: [`${new Date().toLocaleDateString()} - 등록됨`]
      });
      setFormData({
        type: 'solo', parentId: '', parentName: '', name: '', projectName: '',
        location: '', researcher: '', manufacturer: '', description: '',
        collectionDate: new Date().toISOString().split('T')[0], photo: null
      });
      setView('list');
    } catch (e) { alert("저장 실패: 권한을 확인하세요."); }
  };

  const handleDeleteSample = async (sampleId) => {
    if (!confirm('삭제하시겠습니까?')) return;
    try {
      await deleteDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'samples', sampleId));
      if (selectedSample?.id === sampleId) setView('list');
    } catch (e) { alert("삭제 실패"); }
  };

  const updateStatus = async (sample, newStatus) => {
    try {
      const newHistory = [...(sample.history||[]), `${new Date().toLocaleDateString()} - 상태 변경: ${newStatus}`];
      await updateDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'samples', sample.id), { status: newStatus, history: newHistory });
      setSelectedSample(prev => ({...prev, status: newStatus, history: newHistory}));
    } catch (e) { alert("업데이트 실패"); }
  };

  // ----------------------------------------------------------------
  // UI 컴포넌트들
  // ----------------------------------------------------------------
  const Navigation = () => (
    <div className="w-full md:w-64 bg-slate-900 text-white p-6 flex flex-col md:h-screen sticky top-0 z-10 shrink-0">
      <div className="flex items-center gap-3 mb-8 cursor-pointer" onClick={() => setView('list')}>
        <div className="bg-indigo-500 p-2 rounded-lg"><Layers size={24} className="text-white" /></div>
        <div><h1 className="text-xl font-bold tracking-tight">SMS</h1><p className="text-xs text-slate-400">Sample Mgmt System</p></div>
      </div>
      <nav className="flex-1 space-y-2">
        <button onClick={() => setView('list')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg ${view === 'list' ? 'bg-indigo-600' : 'hover:bg-slate-800'}`}><Search size={18} /><span>목록</span></button>
        <button onClick={() => setView('add')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg ${view === 'add' ? 'bg-indigo-600' : 'hover:bg-slate-800'}`}><Plus size={18} /><span>등록</span></button>
      </nav>
      <div className="mt-auto pt-6 border-t border-slate-700 text-xs text-slate-400"><p>Lab Automation v2.1</p></div>
    </div>
  );

  const PermissionErrorBanner = () => (
    <div style={{background: '#fff3cd', color: '#856404', padding: '15px', marginBottom: '20px', borderRadius: '5px', border: '1px solid #ffeeba'}}>
      <h3 style={{margin:0, display:'flex', alignItems:'center', gap:'10px'}}><AlertTriangle /> 데이터베이스 권한 오류</h3>
      <p>Firebase Console &gt; Firestore Database &gt; [규칙] 탭에 아래 내용을 복사해 넣으세요:</p>
      <pre style={{background:'#f8f9fa', padding:'10px', overflowX:'auto'}}>{`rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if true;
    }
  }
}`}</pre>
    </div>
  );

  // 로딩 및 에러 처리 화면 (Tailwind 없이도 보이도록 스타일 적용)
  if (!firebaseConfig.apiKey || firebaseConfig.apiKey === "AIzaSy...") {
    return (
      <div style={{height:'100vh', display:'flex', flexDirection:'column', justifyContent:'center', alignItems:'center', background:'#f0f2f5', fontFamily:'sans-serif'}}>
        <div style={{background:'white', padding:'40px', borderRadius:'10px', boxShadow:'0 4px 6px rgba(0,0,0,0.1)', maxWidth:'500px', textAlign:'center'}}>
          <h2 style={{color:'#ef4444', marginTop:0}}>⚠️ 설정이 필요합니다</h2>
          <p>VS Code에서 <code>App.js</code> 파일을 열고,<br/>상단의 <code>firebaseConfig</code> 변수에 본인의 Firebase 키를 입력해주세요.</p>
        </div>
      </div>
    );
  }

  if (!user) return <div style={{height:'100vh', display:'flex', justifyContent:'center', alignItems:'center'}}>로그인 중...</div>;

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-slate-50 font-sans text-slate-900">
      <Navigation />
      <main className="flex-1 overflow-x-hidden">
        {permissionError && <PermissionErrorBanner />}
        
        {view === 'list' && (
          <div className="p-8 max-w-6xl mx-auto">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold">시료 목록</h2>
              <span className="bg-indigo-100 text-indigo-800 px-3 py-1 rounded-full text-sm">총 {samples.length}개</span>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 mb-6 relative">
              <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
              <input type="text" placeholder="검색..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg outline-none" />
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-600">
                  <thead className="bg-slate-50 text-slate-700 font-semibold uppercase text-xs border-b">
                    <tr><th className="px-6 py-4">시료명</th><th className="px-6 py-4">ID</th><th className="px-6 py-4">상태</th><th className="px-6 py-4 text-right">관리</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {loading ? <tr><td colSpan="4" className="p-8 text-center">로딩 중...</td></tr> : treeData.map(sample => (
                      <tr key={sample.id} className="hover:bg-slate-50">
                        <td className="px-6 py-4">
                          <div className="flex items-center" style={{ paddingLeft: `${sample.depth * 20}px` }}>
                             {sample.depth > 0 && <CornerDownRight size={16} className="mr-2 text-slate-400" />}
                             <span className="font-medium text-slate-900">{sample.name}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4 font-mono text-xs">{sample.id.slice(0,8)}</td>
                        <td className="px-6 py-4">{sample.status}</td>
                        <td className="px-6 py-4 text-right"><button onClick={() => { setSelectedSample(sample); setView('detail'); }} className="text-indigo-600 hover:bg-indigo-50 px-3 py-1 rounded">상세</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {view === 'add' && (
          <div className="p-8 max-w-4xl mx-auto">
            <h2 className="text-2xl font-bold mb-6">시료 등록</h2>
            <form onSubmit={handleAddSample} className="space-y-6">
              <div className="bg-white p-6 rounded-xl border border-slate-200 grid grid-cols-2 gap-4">
                <label className={`border-2 rounded-xl p-4 flex flex-col items-center cursor-pointer ${formData.type === 'solo' ? 'border-indigo-500 bg-indigo-50' : ''}`}>
                  <input type="radio" className="hidden" checked={formData.type === 'solo'} onChange={() => setFormData({...formData, type:'solo'})} />
                  <Beaker /><span className="mt-2 font-bold">단독 시료</span>
                </label>
                <label className={`border-2 rounded-xl p-4 flex flex-col items-center cursor-pointer ${formData.type === 'linked' ? 'border-indigo-500 bg-indigo-50' : ''}`}>
                  <input type="radio" className="hidden" checked={formData.type === 'linked'} onChange={() => setFormData({...formData, type:'linked'})} />
                  <LinkIcon /><span className="mt-2 font-bold">연계 시료</span>
                </label>
              </div>
              {/* 연계 시료 검색창 */}
              {formData.type === 'linked' && (
                <div className="bg-slate-50 p-4 rounded border">
                  <p className="text-sm font-bold mb-2">부모 시료 검색</p>
                  <input type="text" placeholder="ID 또는 이름 검색" className="w-full p-2 border rounded" onChange={(e) => {
                    const term = e.target.value.toLowerCase();
                    // 간단 검색 로직 (실제로는 별도 상태 관리 권장)
                  }} />
                  <div className="mt-2 max-h-40 overflow-y-auto border bg-white rounded">
                    {samples.map(s => (
                      <div key={s.id} className="p-2 hover:bg-slate-100 cursor-pointer flex justify-between" onClick={() => setFormData({...formData, parentId: s.id, parentName: s.name})}>
                        <span>{s.name}</span><span className="text-xs text-gray-400">{s.id}</span>
                      </div>
                    ))}
                  </div>
                  {formData.parentId && <p className="text-green-600 text-sm mt-2">선택됨: {formData.parentName}</p>}
                </div>
              )}
              {/* 상세 정보 입력 */}
              <div className="bg-white p-6 rounded-xl border border-slate-200 grid grid-cols-2 gap-6">
                <input required placeholder="시료명" className="p-3 border rounded" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
                <input placeholder="과제명(책임자)" className="p-3 border rounded" value={formData.projectName} onChange={e => setFormData({...formData, projectName: e.target.value})} />
                <input required placeholder="보관 위치" className="p-3 border rounded" value={formData.location} onChange={e => setFormData({...formData, location: e.target.value})} />
                <input placeholder="담당자" className="p-3 border rounded" value={formData.researcher} onChange={e => setFormData({...formData, researcher: e.target.value})} />
                <input placeholder="출처" className="p-3 border rounded" value={formData.manufacturer} onChange={e => setFormData({...formData, manufacturer: e.target.value})} />
                <input type="date" className="p-3 border rounded" value={formData.collectionDate} onChange={e => setFormData({...formData, collectionDate: e.target.value})} />
                <textarea placeholder="상세 설명" className="col-span-2 p-3 border rounded h-32" value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} />
                <div className="col-span-2 border-2 border-dashed p-6 text-center rounded cursor-pointer">
                  <input type="file" accept="image/*" onChange={handleImageUpload} />
                  <p className="text-sm text-gray-500 mt-2">이미지 업로드 (5MB 이하)</p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setView('list')} className="px-4 py-2 text-slate-600">취소</button>
                <button type="submit" className="px-6 py-2 bg-indigo-600 text-white rounded">등록 완료</button>
              </div>
            </form>
          </div>
        )}

        {view === 'detail' && selectedSample && (
          <div className="p-8 max-w-6xl mx-auto grid grid-cols-3 gap-8">
            <div className="col-span-2 space-y-6">
              <div className="bg-white p-8 rounded-xl border border-slate-200 relative">
                <button onClick={() => handleDeleteSample(selectedSample.id)} className="absolute top-8 right-8 text-red-400"><Trash2 /></button>
                <h2 className="text-3xl font-bold mb-2">{selectedSample.name}</h2>
                <p className="text-slate-400 font-mono text-sm">ID: {selectedSample.id}</p>
                <div className="mt-6 grid grid-cols-2 gap-4">
                  <div><span className="text-slate-500 block">위치</span>{selectedSample.location}</div>
                  <div><span className="text-slate-500 block">담당</span>{selectedSample.researcher}</div>
                </div>
              </div>
              <div className="bg-white p-8 rounded-xl border border-slate-200">
                <h3 className="font-bold mb-4">상세 정보</h3>
                <p className="whitespace-pre-wrap">{selectedSample.description}</p>
                {selectedSample.photo && <img src={selectedSample.photo} alt="시료" className="mt-4 max-h-96 rounded border" />}
              </div>
              <div className="bg-white p-8 rounded-xl border border-slate-200">
                <h3 className="font-bold mb-4">이력 관리</h3>
                <div className="flex gap-2 mb-4">
                  {['보관중', '실험중', '사용완료', '폐기'].map(st => (
                    <button key={st} onClick={() => updateStatus(selectedSample, st)} className="px-3 py-1 border rounded text-sm hover:bg-slate-50">{st}</button>
                  ))}
                </div>
                <div className="space-y-2 text-sm text-slate-600">
                  {selectedSample.history?.slice().reverse().map((h, i) => <div key={i}>• {h}</div>)}
                </div>
              </div>
            </div>
            <div>
              <div className="bg-white p-6 rounded-xl border border-slate-200 sticky top-6">
                <h3 className="font-bold mb-4">라벨 인쇄</h3>
                <div id="print-area" className="border-2 border-black p-2 mb-4">
                  <div className="flex gap-2">
                    <img src={`https://api.qrserver.com/v1/create-qr-code/?size=100x100&data=${selectedSample.id}`} alt="QR" className="w-20 h-20" />
                    <div className="overflow-hidden">
                      <div className="font-bold truncate">{selectedSample.name}</div>
                      <div className="text-xs font-mono">{selectedSample.id.slice(0,8)}</div>
                      <div className="text-xs mt-1">담당: {selectedSample.researcher}</div>
                    </div>
                  </div>
                </div>
                <button onClick={() => window.print()} className="w-full py-2 bg-slate-900 text-white rounded flex items-center justify-center gap-2"><Printer size={16}/> 인쇄하기</button>
              </div>
            </div>
          </div>
        )}
      </main>
      <style>{`@media print { body * { visibility: hidden; } #print-area, #print-area * { visibility: visible; } #print-area { position: absolute; left: 0; top: 0; width: 100%; border: 1px solid black; } }`}</style>
    </div>
  );
}