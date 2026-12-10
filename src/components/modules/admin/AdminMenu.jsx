import React, { useState, useRef, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { APP_ID } from '../../../config/firebase';
import { ADMIN_PASSWORD_HASH } from '../../../config/constants';
import { downloadExcelTemplate } from '../../../utils/excel';
import { formatDateId } from '../../../utils/formatters';

// Helper lokal aman untuk key Firebase & format Rupiah
const encodeSafeKeyLocal = (str) => String(str || '').trim().replace(/[.#$/[\]]/g, '_');

const formatRupiah = (amount) => {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(num);
};

const formatIndonesianDateTime = (isoString) => {
  if (!isoString) return '-';
  try {
    const date = new Date(isoString);
    return date.toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (err) {
    return String(isoString);
  }
};

const AdminMenu = ({ db, tasks = [], groupedTasks = [], employees = [], votings = [], isAdminLogged, setIsAdminLogged }) => {
  const [pwd, setPwd] = useState('');
  const [toast, setToast] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  
  const fileInputRef = useRef(null); // Ref untuk Upload Excel Tugas
  const sdmFileInputRef = useRef(null); // Ref untuk Upload Excel SDM

  // TAB MENU ADMIN UTAMA
  const [activeSubTab, setActiveSubTab] = useState('tugas'); 

  // ================= STATE DATA SDM =================
  const [newEmp, setNewEmp] = useState({ name: '', lp: 'L', kecamatan: '' });
  const [editEmpModal, setEditEmpModal] = useState({ isOpen: false, id: null, name: '', lp: 'L', kecamatan: '' });

  // ================= STATE TUGAS =================
  const [newTask, setNewTask] = useState({ taskName: '', picId: '', target: '', deadline: '', multiTargets: {} });
  const [editModal, setEditModal] = useState({ isOpen: false, type: '', data: {}, oldTaskName: '' });

  // ================= STATE VOTING & IURAN / SUMBANGAN =================
  const [voteTitle, setVoteTitle] = useState('');
  const [voteDescription, setVoteDescription] = useState('');
  const [voteDeadline, setVoteDeadline] = useState('');
  const [voteOptions, setVoteOptions] = useState(['']);
  const [isMulti, setIsMulti] = useState(false);
  const [allowMultipleSubmissions, setAllowMultipleSubmissions] = useState(false);
  const [allowUpdate, setAllowUpdate] = useState(true);
  const [enableNominal, setEnableNominal] = useState(false);
  const [editVoteModal, setEditVoteModal] = useState({
    isOpen: false,
    id: null,
    title: '',
    description: '',
    deadline: '',
    options: [''],
    isMulti: false,
    allowMultipleSubmissions: false,
    allowUpdate: true,
    enableNominal: false
  });

  // ================= STATE ABSENSI & PDF =================
  const [absEventTitle, setAbsEventTitle] = useState('');
  const [absEventDate, setAbsEventDate] = useState('');
  const [absEventTimeLimit, setAbsEventTimeLimit] = useState('23:59');
  const [absEventLocation, setAbsEventLocation] = useState('');
  const [absEventMinRows, setAbsEventMinRows] = useState(29);
  const [attendanceEvents, setAttendanceEvents] = useState([]);
  const [allAttendanceRecords, setAllAttendanceRecords] = useState({});
  const [editAbsEventModal, setEditAbsEventModal] = useState({ isOpen: false, id: null, title: '', date: '', timeLimit: '', location: '', minRows: 29 });

  // ================= STATE PEJABAT TTD =================
  const [signatures, setSignatures] = useState([]);
  const [activeSigId, setActiveSigId] = useState(null);
  const [newSig, setNewSig] = useState({ jabatan: '', nama: '', nip: '' });
  const [editSigModal, setEditSigModal] = useState({ isOpen: false, id: null, jabatan: '', nama: '', nip: '' });

  // ================= STATE REKAP KINERJA & REKAP IURAN/SUMBANGAN =================
  const [rekapMode, setRekapMode] = useState('iuran'); // 'iuran' | 'kinerja'
  const [rekapPeriod, setRekapPeriod] = useState('all');
  const [selectedRekapVoteId, setSelectedRekapVoteId] = useState('');
  const [rekapSearch, setRekapSearch] = useState('');
  const [rekapStatusFilter, setRekapStatusFilter] = useState('ALL');
  const [copiedRekapWA, setCopiedRekapWA] = useState(false);
  const [rekapEditModal, setRekapEditModal] = useState({
    isOpen: false,
    voteId: null,
    sdmName: '',
    options: [],
    nominal: '',
    paymentStatus: 'Lunas / Sudah Setor',
    note: ''
  });

  // Pilih otomatis agenda terbaru untuk sub-menu Rekap Iuran/Sumbangan
  useEffect(() => {
    if ((votings || []).length > 0) {
      const exists = votings.some(v => String(v.id) === String(selectedRekapVoteId));
      if (!selectedRekapVoteId || !exists) {
        const sorted = [...votings].sort((a, b) => String(b.id).localeCompare(String(a.id)));
        setSelectedRekapVoteId(String(sorted[0].id));
      }
    } else {
      setSelectedRekapVoteId('');
    }
  }, [votings, selectedRekapVoteId]);

  // FETCH DATA EVENT & RECORDS ABSENSI (REALTIME)
  useEffect(() => {
    if (!db) return;
    const refEvent = db.ref(`artifacts/${APP_ID}/public/data/attendance_events`);
    refEvent.on('value', (snapshot) => {
      if (snapshot.exists()) {
        const eventsArray = Object.values(snapshot.val()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setAttendanceEvents(eventsArray);
      } else {
        setAttendanceEvents([]);
      }
    });

    const refRecords = db.ref(`artifacts/${APP_ID}/public/data/attendance_records`);
    refRecords.on('value', (snapshot) => {
      if (snapshot.exists()) setAllAttendanceRecords(snapshot.val());
      else setAllAttendanceRecords({});
    });

    return () => { refEvent.off(); refRecords.off(); };
  }, [db]);

  // FETCH DATA TANDA TANGAN
  useEffect(() => {
    if (!db) return;
    const refSigs = db.ref(`artifacts/${APP_ID}/public/data/settings/signatures`);
    refSigs.on('value', (snapshot) => {
      if (snapshot.exists()) setSignatures(Object.values(snapshot.val()));
      else setSignatures([]);
    });

    const refActive = db.ref(`artifacts/${APP_ID}/public/data/settings/activeSignatureId`);
    refActive.on('value', (snapshot) => {
      if (snapshot.exists()) setActiveSigId(snapshot.val());
      else setActiveSigId(null);
    });
    return () => { refSigs.off(); refActive.off(); };
  }, [db]);

  const showToast = (type, message = '') => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  // ================= KALKULASI DATA REKAP IURAN / SUMBANGAN / PENDATAAN =================
  const activeRekapVote = useMemo(() => {
    return (votings || []).find(v => String(v.id) === String(selectedRekapVoteId)) || null;
  }, [votings, selectedRekapVoteId]);

  const iuranRekapSummary = useMemo(() => {
    if (!activeRekapVote) {
      return {
        rows: [],
        optionBreakdown: [],
        grandTotalNominal: 0,
        grandTotalInput: 0,
        respondedCount: 0,
        unrespondedCount: 0,
        entriesCount: 0
      };
    }

    const votesObj = activeRekapVote.votes || {};
    const votesArray = Object.values(votesObj);
    const voters = activeRekapVote.voters && activeRekapVote.voters.length > 0
      ? activeRekapVote.voters
      : (employees || []).map(e => e.name).filter(Boolean);
    const optionsList = activeRekapVote.options || [];

    const allNamesSet = new Set(voters);
    votesArray.forEach(v => {
      if (v && v.name) allNamesSet.add(v.name);
    });
    const allNames = Array.from(allNamesSet).sort((a, b) => a.localeCompare(b));

    const optStats = {};
    optionsList.forEach(o => {
      optStats[o] = { option: o, sdmSet: new Set(), inputCount: 0, totalNominal: 0 };
    });

    const entriesBySdm = {};
    votesArray.forEach(v => {
      if (!v || !v.name) return;
      if (!entriesBySdm[v.name]) entriesBySdm[v.name] = [];
      entriesBySdm[v.name].push(v);

      const nom = Number(v.nominal) || 0;
      const opts = Array.isArray(v.options) ? v.options : [];
      const nomPerOpt = opts.length > 0 ? nom / opts.length : 0;

      opts.forEach(o => {
        if (!optStats[o]) {
          optStats[o] = { option: o, sdmSet: new Set(), inputCount: 0, totalNominal: 0 };
        }
        optStats[o].sdmSet.add(v.name);
        optStats[o].inputCount += 1;
        optStats[o].totalNominal += nomPerOpt;
      });
    });

    let totalNom = 0;
    let totalInp = 0;
    let respCount = 0;
    let unrespCount = 0;

    const rows = allNames.map(name => {
      const entries = entriesBySdm[name] || [];
      const hasResponded = entries.length > 0;
      if (hasResponded) respCount++;
      else unrespCount++;

      let sdmNominal = 0;
      let sdmInputCount = 0;
      const optCounter = {};
      const rawOptions = [];
      const notesArr = [];
      let latestTime = null;
      let latestStatus = hasResponded ? 'Tercatat' : 'Belum Setor';
      let hasAdminOverride = false;

      entries.forEach(ent => {
        sdmNominal += Number(ent.nominal) || 0;
        if (ent.isAdminOverride) hasAdminOverride = true;
        if (ent.note && String(ent.note).trim() !== '') notesArr.push(String(ent.note).trim());
        if (ent.paymentStatus) latestStatus = ent.paymentStatus;
        if (ent.votedAt) {
          if (!latestTime || new Date(ent.votedAt) > new Date(latestTime)) {
            latestTime = ent.votedAt;
          }
        }
        if (Array.isArray(ent.options)) {
          ent.options.forEach(o => {
            optCounter[o] = (optCounter[o] || 0) + 1;
            if (!rawOptions.includes(o)) rawOptions.push(o);
            sdmInputCount++;
          });
        }
      });

      totalNom += sdmNominal;
      totalInp += sdmInputCount;

      const optionsFormatted = Object.entries(optCounter).map(([optName, qty]) =>
        qty > 1 ? `${optName} (${qty}x)` : optName
      );

      return {
        name,
        entries,
        hasResponded,
        totalInput: sdmInputCount,
        optionsList: optionsFormatted,
        rawOptions,
        totalNominal: sdmNominal,
        notes: Array.from(new Set(notesArr)).join('; '),
        paymentStatus: latestStatus,
        lastVotedAt: latestTime,
        hasAdminOverride
      };
    });

    const optBreakdownArr = Object.values(optStats).map(item => ({
      option: item.option,
      sdmCount: item.sdmSet.size,
      inputCount: item.inputCount,
      totalNominal: Math.round(item.totalNominal)
    }));

    return {
      rows,
      optionBreakdown: optBreakdownArr,
      grandTotalNominal: totalNom,
      grandTotalInput: totalInp,
      respondedCount: respCount,
      unrespondedCount: unrespCount,
      entriesCount: votesArray.length
    };
  }, [activeRekapVote, employees]);

  const filteredIuranRows = useMemo(() => {
    return iuranRekapSummary.rows.filter(r => {
      const q = rekapSearch.toLowerCase();
      const matchSearch =
        r.name.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q) ||
        r.optionsList.some(o => o.toLowerCase().includes(q));

      if (rekapStatusFilter === 'SUDAH') return matchSearch && r.hasResponded;
      if (rekapStatusFilter === 'BELUM') return matchSearch && !r.hasResponded;
      return matchSearch;
    });
  }, [iuranRekapSummary.rows, rekapSearch, rekapStatusFilter]);

  if (!isAdminLogged) {
    return (
      <div className="animate-slide-up text-center pt-10 px-4 max-w-sm mx-auto">
        <div className="bg-white border border-slate-200 text-midnight rounded-3xl w-24 h-24 flex items-center justify-center mx-auto mb-6 shadow-soft">
           <i className="fa-solid fa-user-shield text-5xl"></i>
        </div>
        <h3 className="text-2xl font-black text-midnight mb-2 tracking-tight">Super Admin Panel</h3>
        <p className="text-xs text-slate-500 font-bold mb-6">Database dilindungi enkripsi sistem.</p>
        <div className="bg-white rounded-3xl shadow-soft border border-slate-100 p-6">
          <form onSubmit={e => { 
            e.preventDefault(); 
            if (btoa(pwd) === ADMIN_PASSWORD_HASH) { setIsAdminLogged(true); sessionStorage.setItem('adminAuth', 'true'); } 
            else { alert('Password Salah!'); setPwd(''); }
          }}>
            <input type="password" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 text-center text-lg font-black text-midnight tracking-widest mb-4 focus:ring-2 focus:ring-midnight outline-none transition-all shadow-inner" placeholder="PASSWORD" value={pwd} onChange={e => setPwd(e.target.value)}/>
            <button type="submit" className="w-full bg-midnight text-white font-bold py-3.5 rounded-xl shadow-glossy active:scale-95 transition-all flex justify-center items-center gap-2 outline-none cursor-pointer">
              <i className="fa-solid fa-lock-open text-status-selesai"></i> Buka Panel Admin
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ================= LOGIKA TUGAS (SYNC FIREBASE) =================
  const handleAddManual = async (e) => {
    e.preventDefault();
    if (!newTask.taskName || !newTask.picId || !newTask.deadline) { showToast('error', 'Lengkapi semua kolom tugas'); return; }
    setIsSyncing(true);
    try {
      let addedCount = 0;
      const baseId = Date.now();
      const today = new Date().toISOString().split('T')[0];

      if (newTask.picId === 'all') {
         const promises = (employees || []).map((emp, idx) => {
            const rawTgt = parseInt(newTask.multiTargets[emp.id]);
            const tgt = isNaN(rawTgt) ? 0 : rawTgt;
            
            if (tgt > 0) {
               const newId = String(baseId + idx);
               addedCount++;
               return db.ref(`artifacts/${APP_ID}/public/data/tasks/${newId}`).set({ 
                 id: newId, taskName: newTask.taskName.trim(), picId: emp.name, target: tgt, progress: 0, deadline: newTask.deadline, status: 'On Progress', startDate: today 
               });
            }
            return Promise.resolve();
         });
         await Promise.all(promises);
      } else {
         const newId = String(baseId);
         const tgt = parseInt(newTask.target);
         if (tgt > 0) {
           await db.ref(`artifacts/${APP_ID}/public/data/tasks/${newId}`).set({ 
             id: newId, taskName: newTask.taskName.trim(), picId: newTask.picId.toUpperCase().trim(), target: tgt, progress: 0, deadline: newTask.deadline, status: 'On Progress', startDate: today 
           });
           addedCount++;
         }
      }

      if (addedCount > 0) {
         showToast('success', 'Tugas berhasil disimpan'); 
         setNewTask({ taskName: '', picId: '', target: '', deadline: '', multiTargets: {} });
      } else { 
         alert("GAGAL: Pastikan Anda mengisi Target Angka minimal 1.");
         showToast('error', 'Target angka minimal 1'); 
      }
    } catch (err) { 
      console.error(err); showToast('error', 'Gagal menyimpan tugas'); 
    }
    setIsSyncing(false);
  };

  const handleExcelUpload = (e) => {
    const file = e.target.files[0];
    if (!file || !db) return;
    setIsSyncing(true);
    const fileExt = file.name.toLowerCase().split('.').pop();
    const reader = new FileReader();

    reader.onload = async (event) => {
       try {
         let excelData = [];
         if (fileExt === 'csv') {
           const workbook = XLSX.read(event.target.result, { type: 'string' });
           excelData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
         } else {
           const workbook = XLSX.read(new Uint8Array(event.target.result), { type: 'array' });
           excelData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
         }

         const promises = [];
         let addedCount = 0; 
         const today = new Date().toISOString().split('T')[0];

         for (let i = 1; i < excelData.length; i++) {
           const row = excelData[i];
           if (!row || row.length === 0) continue; 
           const taskName = String(row[0] || "").trim(); const picIndicator = String(row[1] || "").trim(); const target = parseInt(row[2]);
           if (!taskName || !picIndicator || isNaN(target) || target <= 0) continue;

           let finalDeadline = new Date().toISOString().split('T')[0];
           const rawDeadline = row[3];
           if (rawDeadline) {
             if (typeof rawDeadline === 'number') {
               const dateObj = new Date((rawDeadline - (25567 + 2)) * 86400 * 1000);
               if (!isNaN(dateObj.getTime())) finalDeadline = dateObj.toISOString().split('T')[0];
             } else {
               const parts = String(rawDeadline).trim().split(/[-/]/);
               if (parts.length === 3) finalDeadline = parts[0].length <= 2 ? `${parts[2]}-${parts[1]}-${parts[0]}` : new Date(String(rawDeadline)).toISOString().split('T')[0];
             }
           }
           const newId = String(Date.now() + Math.floor(Math.random() * 10000) + i);
           promises.push(db.ref(`artifacts/${APP_ID}/public/data/tasks/${newId}`).set({ 
             id: newId, taskName: taskName, picId: picIndicator.toUpperCase(), target: target, progress: 0, deadline: finalDeadline, status: 'On Progress', startDate: today 
           }));
           addedCount++;
         }
         
         if (addedCount > 0) { 
           await Promise.all(promises); showToast('success', `${addedCount} tugas berhasil diunggah`); 
         } else { 
           alert("GAGAL: File Excel kosong atau format tidak sesuai."); showToast('error', 'Format file tidak sesuai'); 
         }
       } catch (error) { showToast('error', 'Gagal membaca file'); } 
       finally { setIsSyncing(false); if(fileInputRef.current) fileInputRef.current.value = ''; }
    };
    if (fileExt === 'csv') reader.readAsText(file); else reader.readAsArrayBuffer(file);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setIsSyncing(true);
    try {
      if (editModal.type === 'group') {
         const promises = (tasks || []).filter(t => t.taskName === editModal.oldTaskName).map(t => { 
            return db.ref(`artifacts/${APP_ID}/public/data/tasks/${t.id}`).update({
               taskName: editModal.data.taskName.trim(), 
               deadline: editModal.data.deadline
            });
         });
         await Promise.all(promises);
      } else {
         const target = parseInt(editModal.data.target); 
         const progress = parseInt(editModal.data.progress); 
         const isDone = progress >= target; 
         
         await db.ref(`artifacts/${APP_ID}/public/data/tasks/${editModal.data.id}`).update({ 
           taskName: editModal.data.taskName.trim(), 
           picId: editModal.data.picId.toUpperCase().trim(), 
           target: target, 
           progress: progress, 
           deadline: editModal.data.deadline, 
           status: isDone ? 'Selesai' : 'On Progress' 
         });
      }
      showToast('success', 'Perubahan disimpan'); 
      setEditModal({ isOpen: false, type: '', data: {}, oldTaskName: '' });
    } catch (err) { showToast('error', 'Gagal menyimpan'); }
    setIsSyncing(false);
  };

  const handleDeleteGroup = async (taskName) => { 
    if (window.confirm(`Hapus kegiatan "${taskName}"?`)) { 
      setIsSyncing(true); 
      const promises = (tasks || []).filter(t => t.taskName === taskName).map(t => db.ref(`artifacts/${APP_ID}/public/data/tasks/${t.id}`).remove()); 
      await Promise.all(promises); 
      showToast('success', 'Kegiatan dihapus'); setIsSyncing(false); 
    } 
  };
  const handleResetGroupProgress = async (taskName) => { 
    if (window.confirm(`Reset progress "${taskName}" ke 0?`)) { 
      setIsSyncing(true); 
      const promises = (tasks || []).filter(t => t.taskName === taskName).map(t => db.ref(`artifacts/${APP_ID}/public/data/tasks/${t.id}`).update({ progress: 0, status: 'On Progress' })); 
      await Promise.all(promises); 
      showToast('success', 'Progress direset'); setIsSyncing(false); 
    } 
  };
  const handleResetIndividualProgress = async (id) => { 
    if (window.confirm(`Reset progress pegawai ke 0?`)) { 
      setIsSyncing(true); 
      await db.ref(`artifacts/${APP_ID}/public/data/tasks/${id}`).update({ progress: 0, status: 'On Progress' }); 
      showToast('success', 'Progress direset'); setIsSyncing(false); 
    } 
  };
  const handleDeletePerson = async (id) => { 
    if (window.confirm(`Hapus pegawai ini dari tugas?`)) { 
      setIsSyncing(true); 
      await db.ref(`artifacts/${APP_ID}/public/data/tasks/${id}`).remove(); 
      showToast('success', 'Pegawai dihapus'); setIsSyncing(false); 
    } 
  };

  // ================= CRUD DATA SDM & UPLOAD EXCEL =================
  const handleAddEmployee = async (e) => {
    e.preventDefault();
    if(!newEmp.name || !db) return showToast('error', 'Nama SDM wajib diisi');
    setIsSyncing(true);
    try {
      const newId = Date.now().toString();
      await db.ref(`artifacts/${APP_ID}/public/data/employees/${newId}`).set({
        id: newId,
        name: newEmp.name.toUpperCase().trim(),
        lp: newEmp.lp,
        kecamatan: newEmp.kecamatan.trim()
      });
      showToast('success', 'SDM ditambahkan');
      setNewEmp({ name: '', lp: 'L', kecamatan: '' });
    } catch(err) { showToast('error', 'Gagal menambah SDM'); }
    setIsSyncing(false);
  };

  // ALGORITMA UPLOAD EXCEL DATABASE SDM
  const handleExcelUploadSDM = (e) => {
    const file = e.target.files[0];
    if (!file || !db) return;
    setIsSyncing(true);
    const fileExt = file.name.toLowerCase().split('.').pop();
    const reader = new FileReader();

    reader.onload = async (event) => {
       try {
         let excelData = [];
         if (fileExt === 'csv') {
           const workbook = XLSX.read(event.target.result, { type: 'string' });
           excelData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
         } else {
           const workbook = XLSX.read(new Uint8Array(event.target.result), { type: 'array' });
           excelData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
         }

         const promises = [];
         let addedCount = 0; 

         for (let i = 1; i < excelData.length; i++) {
           const row = excelData[i];
           if (!row || row.length === 0) continue; 
           
           const nama = String(row[0] || "").toUpperCase().trim();
           const lp = String(row[1] || "L").toUpperCase().trim();
           const kecamatan = String(row[2] || "").trim();
           
           if (!nama) continue;

           const finalLp = (lp === 'P' || lp === 'PEREMPUAN') ? 'P' : 'L';
           const newId = String(Date.now() + Math.floor(Math.random() * 10000) + i);
           
           promises.push(db.ref(`artifacts/${APP_ID}/public/data/employees/${newId}`).set({ 
             id: newId, 
             name: nama, 
             lp: finalLp, 
             kecamatan: kecamatan 
           }));
           addedCount++;
         }
         
         if (addedCount > 0) { 
           await Promise.all(promises); 
           showToast('success', `${addedCount} SDM diunggah`); 
         } else { 
           alert("GAGAL: File Excel kosong atau format tidak sesuai (Isi Nama di Kolom A)."); showToast('error', 'Format file salah'); 
         }
       } catch (error) { console.error(error); showToast('error', 'Gagal membaca file'); } 
       finally { setIsSyncing(false); if(sdmFileInputRef.current) sdmFileInputRef.current.value = ''; }
    };
    if (fileExt === 'csv') reader.readAsText(file); else reader.readAsArrayBuffer(file);
  };

  const handleEditEmployee = async (e) => {
    e.preventDefault();
    if(!editEmpModal.name || !db) return showToast('error', 'Nama wajib diisi');
    setIsSyncing(true);
    try {
      await db.ref(`artifacts/${APP_ID}/public/data/employees/${editEmpModal.id}`).update({
        name: editEmpModal.name.toUpperCase().trim(),
        lp: editEmpModal.lp,
        kecamatan: editEmpModal.kecamatan.trim()
      });
      showToast('success', 'Data SDM diperbarui');
      setEditEmpModal({ isOpen: false, id: null, name: '', lp: 'L', kecamatan: '' });
    } catch(err) { showToast('error', 'Gagal memperbarui'); }
    setIsSyncing(false);
  };

  const handleDeleteEmployee = async (id) => {
    if(window.confirm('Yakin ingin menghapus permanen data SDM ini dari Database?')) {
      setIsSyncing(true);
      try {
        await db.ref(`artifacts/${APP_ID}/public/data/employees/${id}`).remove();
        showToast('success', 'SDM dihapus');
      } catch(err) { showToast('error', 'Gagal menghapus'); }
      setIsSyncing(false);
    }
  };

  // ================= CRUD PENGATURAN TANDA TANGAN =================
  const handleAddSignature = async (e) => {
    e.preventDefault();
    setIsSyncing(true);
    try {
      const id = Date.now();
      await db.ref(`artifacts/${APP_ID}/public/data/settings/signatures/${id}`).set({ id, ...newSig });
      if (!activeSigId) await db.ref(`artifacts/${APP_ID}/public/data/settings/activeSignatureId`).set(id);
      showToast('success', 'Pejabat TTD ditambahkan'); setNewSig({ jabatan: '', nama: '', nip: '' });
    } catch (err) { showToast('error', 'Gagal menyimpan'); }
    setIsSyncing(false);
  };
  const handleEditSignature = async (e) => {
    e.preventDefault();
    setIsSyncing(true);
    try {
      await db.ref(`artifacts/${APP_ID}/public/data/settings/signatures/${editSigModal.id}`).update({ jabatan: editSigModal.jabatan, nama: editSigModal.nama, nip: editSigModal.nip });
      showToast('success', 'Pejabat TTD diperbarui'); setEditSigModal({ isOpen: false, id: null, jabatan: '', nama: '', nip: '' });
    } catch (err) { showToast('error', 'Gagal memperbarui'); }
    setIsSyncing(false);
  };
  const handleDeleteSignature = async (id) => {
    if(window.confirm("Hapus Pejabat Penandatangan ini?")) {
      setIsSyncing(true);
      await db.ref(`artifacts/${APP_ID}/public/data/settings/signatures/${id}`).remove();
      if(activeSigId === id) await db.ref(`artifacts/${APP_ID}/public/data/settings/activeSignatureId`).remove();
      showToast('success', 'Pejabat TTD dihapus'); setIsSyncing(false);
    }
  };
  const handleActivateSignature = async (id) => {
    setIsSyncing(true); await db.ref(`artifacts/${APP_ID}/public/data/settings/activeSignatureId`).set(id); showToast('success', 'Pejabat aktif diperbarui'); setIsSyncing(false);
  };

  // ================= CRUD KEGIATAN ABSENSI =================
  const handleCreateAttendanceEvent = async (e) => {
    e.preventDefault();
    if (!absEventTitle || !absEventDate || !absEventLocation || !absEventTimeLimit) return;
    setIsSyncing(true);
    try {
      const newId = Date.now();
      await db.ref(`artifacts/${APP_ID}/public/data/attendance_events/${newId}`).set({
        id: newId, title: absEventTitle.trim(), date: absEventDate, timeLimit: absEventTimeLimit, location: absEventLocation.trim(), minRows: parseInt(absEventMinRows) || 29, createdAt: new Date().toISOString()
      });
      showToast('success', 'Form absensi diterbitkan');
      setAbsEventTitle(''); setAbsEventDate(''); setAbsEventTimeLimit('23:59'); setAbsEventLocation(''); setAbsEventMinRows(29);
    } catch (error) { showToast('error', 'Gagal membuat form absensi'); }
    setIsSyncing(false);
  };
  const handleEditAttendanceEvent = async (e) => {
    e.preventDefault();
    setIsSyncing(true);
    try {
      await db.ref(`artifacts/${APP_ID}/public/data/attendance_events/${editAbsEventModal.id}`).update({
        title: editAbsEventModal.title.trim(), date: editAbsEventModal.date, timeLimit: editAbsEventModal.timeLimit, location: editAbsEventModal.location.trim(), minRows: parseInt(editAbsEventModal.minRows) || 29
      });
      showToast('success', 'Kegiatan absensi diperbarui'); setEditAbsEventModal({ isOpen: false, id: null, title: '', date: '', timeLimit: '', location: '', minRows: 29 });
    } catch (err) { showToast('error', 'Gagal memperbarui'); }
    setIsSyncing(false);
  };
  const handleDeleteAttendanceEvent = async (eventId) => {
    if(window.confirm("Hapus kegiatan absensi ini berserta seluruh riwayat rekamannya?")) {
      setIsSyncing(true);
      try {
        await db.ref(`artifacts/${APP_ID}/public/data/attendance_events/${eventId}`).remove();
        await db.ref(`artifacts/${APP_ID}/public/data/attendance_records/${eventId}`).remove();
        showToast('success', 'Kegiatan absensi dihapus');
      } catch(e) { showToast('error', 'Gagal menghapus'); }
      setIsSyncing(false);
    }
  };

  // ================= EXPORT PDF ABSENSI F4 =================
  const handleExportPDF = async (event) => {
    const records = allAttendanceRecords[event.id] || {};
    const sigToUse = (signatures || []).find(s => s.id === activeSigId) || { jabatan: 'Pejabat', nama: 'Nama Pejabat', nip: '-' };
    const doc = new jsPDF('p', 'mm', [215.9, 330]);
    
    doc.setFontSize(12); doc.setFont("helvetica", "bold");
    doc.text("DAFTAR HADIR", 107.95, 20, { align: "center" });
    doc.text(event.title.toUpperCase(), 107.95, 26, { align: "center" });
    
    doc.setFontSize(10); doc.setFont("helvetica", "normal");
    const displayDate = formatDateId(event.date);
    doc.text(`HARI / TANGGAL`, 15, 38); doc.text(`: ${displayDate}`, 55, 38);
    doc.text(`TEMPAT`, 15, 44); doc.text(`: ${event.location}`, 55, 44);

    const tableColumn = ["NO.", "N A M A", "L/P", "JABATAN/INSTANSI", "TANDA TANGAN"];
    const tableRows = [];
    let currentNo = 1;

    (employees || []).forEach((emp) => {
      let signatureStr = currentNo % 2 !== 0 ? `${currentNo}. ` : `           ${currentNo}. `;
      const lpStr = emp.lp || emp.gender || emp.jk || ""; 
      
      tableRows.push([currentNo, emp.name, lpStr, "SDM PKH", signatureStr]);
      currentNo++;
    });

    const targetMin = parseInt(event.minRows) || 29;
    while(currentNo <= targetMin) {
      const sig = currentNo % 2 !== 0 ? `${currentNo}. ` : `           ${currentNo}. `;
      tableRows.push([currentNo, "", "", "", sig]);
      currentNo++;
    }

    autoTable(doc, {
      head: [tableColumn], body: tableRows, startY: 50, theme: 'grid', margin: { left: 15, right: 15 },
      styles: { fontSize: 10, cellPadding: 3, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1, overflow: 'linebreak', valign: 'middle' },
      headStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center', valign: 'middle' },
      columnStyles: { 0: { halign: 'center', cellWidth: 10 }, 1: { cellWidth: 65 }, 2: { halign: 'center', cellWidth: 15 }, 3: { halign: 'center', cellWidth: 40 }, 4: { cellWidth: 55.9, valign: 'middle' } }
    });

    const finalY = doc.lastAutoTable.finalY + 15; 
    const pageWidth = doc.internal.pageSize.getWidth();
    const sigX = pageWidth - 60;
    
    doc.setFontSize(10); doc.setFont("helvetica", "normal");
    doc.text("Mengetahui,", sigX, finalY, { align: "center" });
    doc.text(sigToUse.jabatan, sigX, finalY + 5, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.text(sigToUse.nama, sigX, finalY + 25, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.text(`NIP. ${sigToUse.nip}`, sigX, finalY + 30, { align: "center" });
    doc.save(`Daftar_Hadir_${event.title.replace(/\s+/g, '_')}.pdf`);
  };

  // ================= ALGORITMA REKAPITULASI KINERJA =================
  const getRekapData = () => {
    let startDate = new Date(0);
    const now = new Date();
    
    if (rekapPeriod === '1m') startDate = new Date(now.setMonth(now.getMonth() - 1));
    else if (rekapPeriod === '3m') startDate = new Date(now.setMonth(now.getMonth() - 3));
    else if (rekapPeriod === '6m') startDate = new Date(now.setMonth(now.getMonth() - 6));
    else if (rekapPeriod === '1y') startDate = new Date(now.setFullYear(now.getFullYear() - 1));

    const validEvents = (attendanceEvents || []).filter(e => new Date(e.date) >= startDate);
    const validTasks = (tasks || []).filter(t => new Date(t.deadline || t.startDate) >= startDate);
    const validVotes = (votings || []).filter(v => new Date(v.createdAt) >= startDate);

    const stats = (employees || []).map(emp => {
      let abs = { h: 0, i: 0, s: 0, a: 0 };
      let tsk = { sel: 0, kur: 0, tid: 0 };
      let vts = { v: 0, x: 0 };

      validEvents.forEach(ev => {
         const recs = allAttendanceRecords[ev.id] || {};
         const userRec = recs[emp.name];
         const isExpired = new Date() > new Date(`${ev.date}T${ev.timeLimit || '23:59'}`);
         if (userRec) {
           if (userRec.status === 'Hadir') abs.h++;
           else if (userRec.status === 'Izin') abs.i++;
           else if (userRec.status === 'Sakit') abs.s++;
         } else if (isExpired) {
           abs.a++;
         }
      });

      validTasks.forEach(t => {
         if (t.picId && t.picId.toUpperCase() === emp.name.toUpperCase()) {
           if (t.progress >= t.target) tsk.sel++;
           else if (t.progress > 0) tsk.kur++;
           else tsk.tid++;
         }
      });

      validVotes.forEach(v => {
         let hasVoted = false;
         if (v.votes) {
           if (Object.keys(v.votes).includes(emp.name)) hasVoted = true;
           else if (Object.values(v.votes).some(item => item && item.name === emp.name)) hasVoted = true;
         }
         if (hasVoted) vts.v++; else vts.x++;
      });

      const score = (abs.h * 10) + ((abs.i + abs.s) * 5) + (tsk.sel * 20) + (tsk.kur * 10) + (vts.v * 5);
      const lpStr = emp.lp || emp.gender || emp.jk || "";

      return { name: emp.name, lpStr, abs, tsk, vts, score };
    });

    return stats.sort((a, b) => b.score - a.score);
  };

  const handleExportRekapPDF = () => {
    const data = getRekapData();
    const sigToUse = (signatures || []).find(s => s.id === activeSigId) || { jabatan: 'Pejabat', nama: 'Nama Pejabat', nip: '-' };
    const doc = new jsPDF('l', 'mm', [330, 215.9]); 
    
    doc.setFontSize(14); doc.setFont("helvetica", "bold");
    doc.text("REKAPITULASI & RANKING KINERJA SDM PKH", 165, 20, { align: "center" });
    
    doc.setFontSize(10); doc.setFont("helvetica", "normal");
    const periodStr = rekapPeriod === 'all' ? 'Keseluruhan (All-time)' : rekapPeriod === '1m' ? '1 Bulan Terakhir' : rekapPeriod === '3m' ? '3 Bulan Terakhir' : rekapPeriod === '6m' ? '6 Bulan Terakhir' : '1 Tahun Terakhir';
    doc.text(`Periode: ${periodStr}`, 15, 30);
    doc.text(`Tanggal Cetak: ${formatDateId(new Date().toISOString().split('T')[0])}`, 15, 36);

    const tableColumn = ["RANK", "NAMA SDM", "L/P", "ABSENSI (H/I/S/A)", "TUGAS (Selesai/Kurang/Tidak)", "VOTING (Ikut/Abstain)", "SKOR AKHIR"];
    const tableRows = data.map((d, i) => [
      i + 1, d.name, d.lpStr, 
      `${d.abs.h} / ${d.abs.i} / ${d.abs.s} / ${d.abs.a}`, 
      `${d.tsk.sel} / ${d.tsk.kur} / ${d.tsk.tid}`, 
      `${d.vts.v} / ${d.vts.x}`, 
      d.score
    ]);

    autoTable(doc, {
      head: [tableColumn], body: tableRows, startY: 42, theme: 'grid', margin: { left: 15, right: 15 },
      styles: { fontSize: 9, cellPadding: 3, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
      headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center' },
      columnStyles: { 0: { halign: 'center', cellWidth: 15 }, 1: { cellWidth: 70 }, 2: { halign: 'center', cellWidth: 15 }, 3: { halign: 'center' }, 4: { halign: 'center' }, 5: { halign: 'center' }, 6: { halign: 'center', fontStyle: 'bold' } }
    });

    const finalY = doc.lastAutoTable.finalY + 15; 
    const sigX = 270;
    
    doc.setFontSize(10); doc.setFont("helvetica", "normal");
    doc.text("Mengetahui,", sigX, finalY, { align: "center" });
    doc.text(sigToUse.jabatan, sigX, finalY + 5, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.text(sigToUse.nama, sigX, finalY + 25, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.text(`NIP. ${sigToUse.nip}`, sigX, finalY + 30, { align: "center" });
    doc.save(`Rekap_Kinerja_${periodStr.replace(/\s+/g, '_')}.pdf`);
  };

  // ================= LOGIKA REKAP IURAN / SUMBANGAN / PENDATAAN =================
  const handleOpenRekapEditModal = (row) => {
    if (!activeRekapVote) return;
    const defaultOpts = row.rawOptions && row.rawOptions.length > 0
      ? row.rawOptions
      : (activeRekapVote.options && activeRekapVote.options.length > 0 ? [activeRekapVote.options[0]] : []);
    setRekapEditModal({
      isOpen: true,
      voteId: activeRekapVote.id,
      sdmName: row.name,
      options: defaultOpts,
      nominal: row.totalNominal > 0 ? String(row.totalNominal) : '',
      paymentStatus: row.hasResponded ? row.paymentStatus : 'Lunas / Sudah Setor',
      note: row.notes || ''
    });
  };

  const handleSaveRekapIuran = async (e) => {
    e.preventDefault();
    if (!db || !rekapEditModal.voteId || !rekapEditModal.sdmName || rekapEditModal.options.length === 0) {
      showToast('error', 'Pilih minimal 1 kategori/opsi');
      return;
    }
    setIsSyncing(true);
    try {
      const safeKey = encodeSafeKeyLocal(rekapEditModal.sdmName);
      const targetVote = (votings || []).find(v => String(v.id) === String(rekapEditModal.voteId));
      const votesObj = targetVote?.votes || {};

      // Bersihkan kunci akumulasi lama milik SDM ini agar nilai edit admin sinkron & tidak ganda
      const oldKeys = Object.keys(votesObj).filter(k => votesObj[k]?.name === rekapEditModal.sdmName);
      for (const k of oldKeys) {
        if (k !== safeKey) {
          await db.ref(`artifacts/${APP_ID}/public/data/votings/${rekapEditModal.voteId}/votes/${k}`).remove();
        }
      }

      const payload = {
        name: rekapEditModal.sdmName,
        options: rekapEditModal.options,
        nominal: Number(rekapEditModal.nominal) || 0,
        paymentStatus: rekapEditModal.paymentStatus || 'Lunas / Sudah Setor',
        note: rekapEditModal.note ? rekapEditModal.note.trim() : '',
        votedAt: new Date().toISOString(),
        isAdminOverride: true
      };

      await db.ref(`artifacts/${APP_ID}/public/data/votings/${rekapEditModal.voteId}/votes/${safeKey}`).set(payload);
      showToast('success', 'Data rekap berhasil disimpan');
      setRekapEditModal({
        isOpen: false,
        voteId: null,
        sdmName: '',
        options: [],
        nominal: '',
        paymentStatus: 'Lunas / Sudah Setor',
        note: ''
      });
    } catch (err) {
      console.error(err);
      showToast('error', 'Gagal menyimpan data rekap');
    }
    setIsSyncing(false);
  };

  const handleCopyIuranRekapWA = () => {
    if (!activeRekapVote) return;
    const { rows, grandTotalNominal, respondedCount } = iuranRekapSummary;
    const tgl = new Date().toLocaleDateString('id-ID', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });

    const sudahList = rows.filter(r => r.hasResponded);
    const belumList = rows.filter(r => !r.hasResponded);

    const sudahLines = sudahList.length > 0
      ? sudahList.map((r, idx) => {
          const optText = r.optionsList.join(', ');
          const nomText = r.totalNominal > 0 ? ` — *${formatRupiah(r.totalNominal)}*` : '';
          const statusText = r.paymentStatus && r.paymentStatus !== 'Tercatat' ? ` [${r.paymentStatus}]` : '';
          const noteText = r.notes ? ` (${r.notes})` : '';
          return `${idx + 1}. ${r.name} (${optText})${nomText}${statusText}${noteText}`;
        }).join('\n')
      : '- Belum ada data masuk -';

    const belumLines = belumList.length > 0
      ? `\n\n⏳ *Belum Mengisi / Setor (${belumList.length} SDM):*\n` +
        belumList.map((r, idx) => `${idx + 1}. ${r.name}`).join('\n')
      : '\n\n✅ *Seluruh SDM (100%) telah berpartisipasi!*';

    const text = `*LAPORAN REKAPITULASI IURAN / SUMBANGAN & PENDATAAN*\n` +
      `📌 *${activeRekapVote.title.toUpperCase()}*\n` +
      `🗓️ Update: ${tgl}\n\n` +
      `📊 *RINGKASAN:*\n` +
      `• Partisipasi: *${respondedCount} / ${rows.length} SDM*\n` +
      (grandTotalNominal > 0 ? `• Total Terkumpul: *${formatRupiah(grandTotalNominal)}*\n` : '') +
      `\n✅ *DAFTAR SUDAH SETOR / MENGISI (${sudahList.length} SDM):*\n` +
      `${sudahLines}` +
      `${belumLines}\n\n` +
      `_Terima kasih atas partisipasi dan kebersamaannya._`;

    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedRekapWA(true);
        setTimeout(() => setCopiedRekapWA(false), 3000);
      });
    } else {
      window.prompt("Salin laporan rekapitulasi WhatsApp berikut:", text);
    }
  };

  const handleExportIuranRekapExcel = () => {
    if (!activeRekapVote) return;
    const { rows, optionBreakdown, grandTotalNominal, grandTotalInput, respondedCount } = iuranRekapSummary;

    const wb = XLSX.utils.book_new();

    // Sheet 1: Rincian Seluruh SDM
    const sheet1Data = [
      ['LAPORAN REKAPITULASI IURAN / SUMBANGAN & PENDATAAN'],
      [`Agenda: ${activeRekapVote.title}`],
      [`Tanggal Cetak: ${formatDateId(new Date().toISOString().split('T')[0])}`],
      [],
      ['NO', 'NAMA SDM', 'KATEGORI / PILIHAN', 'TOTAL INPUT', 'NOMINAL (RP)', 'STATUS', 'KETERANGAN / CATATAN', 'WAKTU INPUT'],
      ...rows.map((r, idx) => [
        idx + 1,
        r.name,
        r.optionsList.length > 0 ? r.optionsList.join(', ') : '-',
        r.totalInput,
        r.totalNominal,
        r.hasResponded ? r.paymentStatus : 'Belum Setor',
        r.notes || '-',
        r.lastVotedAt ? formatIndonesianDateTime(r.lastVotedAt) : '-'
      ]),
      [],
      ['', `TOTAL KESELURUHAN (${respondedCount} DARI ${rows.length} SDM)`, '', grandTotalInput, grandTotalNominal, '', '', '']
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(sheet1Data);
    XLSX.utils.book_append_sheet(wb, ws1, 'Rekap_Per_SDM');

    // Sheet 2: Rekap Per Kategori / Opsi
    const sheet2Data = [
      ['REKAPITULASI PER KATEGORI / OPSI'],
      [`Agenda: ${activeRekapVote.title}`],
      [],
      ['NO', 'KATEGORI / OPSI PILIHAN', 'JUMLAH SDM', 'TOTAL INPUT', 'TOTAL NOMINAL (RP)'],
      ...optionBreakdown.map((item, idx) => [
        idx + 1,
        item.option,
        item.sdmCount,
        item.inputCount,
        item.totalNominal
      ]),
      ['', 'TOTAL REKAPITULASI OPSI', respondedCount, grandTotalInput, grandTotalNominal]
    ];
    const ws2 = XLSX.utils.aoa_to_sheet(sheet2Data);
    XLSX.utils.book_append_sheet(wb, ws2, 'Rekap_Per_Kategori');

    XLSX.writeFile(wb, `Laporan_Rekap_${activeRekapVote.title.replace(/\s+/g, '_')}.xlsx`);
  };

  const handleExportIuranRekapPDF = () => {
    if (!activeRekapVote) return;
    const { rows, optionBreakdown, grandTotalNominal, grandTotalInput, respondedCount, unrespondedCount } = iuranRekapSummary;
    const sigToUse = (signatures || []).find(s => s.id === activeSigId) || { jabatan: 'Ketua Tim PKH Tapin', nama: 'M. ZAEN SYACHRULLAH', nip: '-' };
    const doc = new jsPDF('p', 'mm', [215.9, 330]); // Ukuran F4 Portrait

    doc.setFontSize(13); doc.setFont("helvetica", "bold");
    doc.text("LAPORAN REKAPITULASI IURAN, SUMBANGAN & PENDATAAN", 107.95, 18, { align: "center" });
    doc.setFontSize(12);
    doc.text(activeRekapVote.title.toUpperCase(), 107.95, 24, { align: "center" });

    doc.setFontSize(9.5); doc.setFont("helvetica", "normal");
    const todayStr = formatDateId(new Date().toISOString().split('T')[0]);
    doc.text(`Tanggal Cetak`, 15, 34); doc.text(`: ${todayStr}`, 52, 34);
    doc.text(`Partisipasi SDM`, 15, 39); doc.text(`: ${respondedCount} Sudah Mengisi / ${unrespondedCount} Belum (Total ${rows.length} SDM)`, 52, 39);
    doc.text(`Total Dana Terkumpul`, 15, 44); doc.setFont("helvetica", "bold");
    doc.text(`: ${formatRupiah(grandTotalNominal)}`, 52, 44);

    // Tabel 1: Ringkasan per Kategori / Opsi
    doc.setFontSize(10); doc.setFont("helvetica", "bold");
    doc.text("1. RINGKASAN PER KATEGORI / OPSI", 15, 53);

    const optHead = [["NO", "KATEGORI / OPSI PILIHAN", "JUMLAH SDM", "TOTAL INPUT", "TOTAL NOMINAL (RP)"]];
    const optBody = optionBreakdown.map((item, idx) => [
      idx + 1,
      item.option,
      `${item.sdmCount} SDM`,
      `${item.inputCount}x`,
      item.totalNominal > 0 ? formatRupiah(item.totalNominal) : '-'
    ]);
    optBody.push([
      { content: 'TOTAL REKAPITULASI OPSI', colSpan: 2, styles: { halign: 'center', fontStyle: 'bold', fillColor: [240, 240, 240] } },
      { content: `${respondedCount} SDM`, styles: { halign: 'center', fontStyle: 'bold', fillColor: [240, 240, 240] } },
      { content: `${grandTotalInput}x`, styles: { halign: 'center', fontStyle: 'bold', fillColor: [240, 240, 240] } },
      { content: formatRupiah(grandTotalNominal), styles: { halign: 'right', fontStyle: 'bold', fillColor: [240, 240, 240] } }
    ]);

    autoTable(doc, {
      head: optHead,
      body: optBody,
      startY: 56,
      theme: 'grid',
      margin: { left: 15, right: 15 },
      styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
      headStyles: { fillColor: [235, 240, 245], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center' },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        1: { cellWidth: 75.9 },
        2: { halign: 'center', cellWidth: 30 },
        3: { halign: 'center', cellWidth: 30 },
        4: { halign: 'right', cellWidth: 40 }
      }
    });

    // Tabel 2: Rincian Seluruh SDM
    const nextY = doc.lastAutoTable.finalY + 8;
    doc.setFontSize(10); doc.setFont("helvetica", "bold");
    doc.text("2. RINCIAN REKAPITULASI SELURUH SDM", 15, nextY);

    const sdmHead = [["NO", "NAMA SDM", "KATEGORI / PILIHAN", "NOMINAL (RP)", "STATUS", "KETERANGAN"]];
    const sdmBody = rows.map((r, idx) => [
      idx + 1,
      r.name,
      r.optionsList.length > 0 ? r.optionsList.join(', ') : '-',
      r.totalNominal > 0 ? formatRupiah(r.totalNominal) : '-',
      r.hasResponded ? r.paymentStatus : 'Belum Setor',
      r.notes || '-'
    ]);
    sdmBody.push([
      { content: `GRAND TOTAL (${respondedCount} DARI ${rows.length} SDM)`, colSpan: 3, styles: { halign: 'center', fontStyle: 'bold', fillColor: [240, 240, 240] } },
      { content: formatRupiah(grandTotalNominal), styles: { halign: 'right', fontStyle: 'bold', fillColor: [240, 240, 240] } },
      { content: `Item: ${grandTotalInput}`, colSpan: 2, styles: { halign: 'center', fontStyle: 'bold', fillColor: [240, 240, 240] } }
    ]);

    autoTable(doc, {
      head: sdmHead,
      body: sdmBody,
      startY: nextY + 3,
      theme: 'grid',
      margin: { left: 15, right: 15 },
      styles: { fontSize: 8.5, cellPadding: 2.3, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
      headStyles: { fillColor: [235, 240, 245], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center' },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        1: { cellWidth: 50 },
        2: { cellWidth: 38 },
        3: { halign: 'right', cellWidth: 28 },
        4: { halign: 'center', cellWidth: 28 },
        5: { cellWidth: 31.9 }
      }
    });

    const finalY = doc.lastAutoTable.finalY + 14;
    const pageWidth = doc.internal.pageSize.getWidth();
    const sigX = pageWidth - 60;

    doc.setFontSize(9.5); doc.setFont("helvetica", "normal");
    doc.text(`Tapin, ${todayStr}`, sigX, finalY, { align: "center" });
    doc.text(sigToUse.jabatan, sigX, finalY + 5, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.text(sigToUse.nama, sigX, finalY + 24, { align: "center" });
    if (sigToUse.nip && sigToUse.nip !== '-') {
      doc.setFont("helvetica", "normal");
      doc.text(`NIP. ${sigToUse.nip}`, sigX, finalY + 29, { align: "center" });
    }

    doc.save(`Laporan_Rekap_Iuran_${activeRekapVote.title.replace(/\s+/g, '_')}.pdf`);
  };

  // ================= LOGIKA VOTING & IURAN (PERBAIKAN VALIDASI & FIREBASE SAFE) =================
  const handleCreateVoting = async (e) => {
    e.preventDefault();
    if (!db) {
      showToast('error', 'Database belum terhubung, coba lagi');
      return;
    }

    const cleanTitle = String(voteTitle || '').trim();
    if (!cleanTitle) {
      showToast('error', 'Judul agenda wajib diisi');
      return;
    }

    const cleanOptions = (voteOptions || []).map(o => String(o || '').trim()).filter(o => o !== '');
    const minRequiredOptions = enableNominal ? 1 : 2;

    if (cleanOptions.length < minRequiredOptions) {
      showToast(
        'error',
        enableNominal
          ? 'Isi minimal 1 kategori/opsi pilihan'
          : 'Voting biasa wajib minimal 2 opsi pilihan'
      );
      return;
    }

    setIsSyncing(true);
    try {
      const newId = String(Date.now());
      const cleanVoters = (employees || [])
        .map(emp => (emp && emp.name ? String(emp.name).trim() : ''))
        .filter(Boolean);

      const payload = {
        id: newId,
        title: cleanTitle,
        description: String(voteDescription || '').trim(),
        deadline: voteDeadline || '',
        options: cleanOptions,
        isMulti: Boolean(isMulti),
        allowMultipleSubmissions: Boolean(allowMultipleSubmissions),
        allowUpdate: allowMultipleSubmissions ? false : Boolean(allowUpdate),
        enableNominal: Boolean(enableNominal),
        voters: cleanVoters,
        createdAt: new Date().toISOString().split('T')[0],
        status: 'Active'
      };

      await db.ref(`artifacts/${APP_ID}/public/data/votings/${newId}`).set(payload);
      showToast('success', 'Agenda berhasil diterbitkan!');
      setVoteTitle('');
      setVoteDescription('');
      setVoteDeadline('');
      setVoteOptions(['']);
      setIsMulti(false);
      setAllowMultipleSubmissions(false);
      setAllowUpdate(true);
      setEnableNominal(false);
      setSelectedRekapVoteId(newId);
    } catch (err) {
      console.error('Error menerbitkan agenda:', err);
      showToast('error', err?.message || 'Gagal menerbitkan agenda ke database');
    }
    setIsSyncing(false);
  };

  const handleSaveEditVote = async (e) => { 
    e.preventDefault(); 
    if (!db || !editVoteModal.id) {
      showToast('error', 'Koneksi database terputus');
      return;
    }

    const cleanTitle = String(editVoteModal.title || '').trim();
    if (!cleanTitle) {
      showToast('error', 'Judul agenda wajib diisi');
      return;
    }

    const cleanOptions = (editVoteModal.options || []).map(o => String(o || '').trim()).filter(o => o !== ''); 
    const minRequiredOptions = editVoteModal.enableNominal ? 1 : 2;

    if (cleanOptions.length < minRequiredOptions) {
      showToast(
        'error',
        editVoteModal.enableNominal
          ? 'Isi minimal 1 kategori/opsi pilihan'
          : 'Voting biasa wajib minimal 2 opsi pilihan'
      );
      return;
    }

    setIsSyncing(true); 
    try {
      await db.ref(`artifacts/${APP_ID}/public/data/votings/${editVoteModal.id}`).update({
        title: cleanTitle,
        description: String(editVoteModal.description || '').trim(),
        deadline: editVoteModal.deadline || '',
        options: cleanOptions,
        isMulti: Boolean(editVoteModal.isMulti),
        allowMultipleSubmissions: Boolean(editVoteModal.allowMultipleSubmissions),
        allowUpdate: editVoteModal.allowMultipleSubmissions ? false : Boolean(editVoteModal.allowUpdate),
        enableNominal: Boolean(editVoteModal.enableNominal)
      }); 
      showToast('success', 'Agenda berhasil diperbarui');
      setEditVoteModal({
        isOpen: false,
        id: null,
        title: '',
        description: '',
        deadline: '',
        options: [''],
        isMulti: false,
        allowMultipleSubmissions: false,
        allowUpdate: true,
        enableNominal: false
      });
    } catch (err) {
      console.error('Error update agenda:', err);
      showToast('error', err?.message || 'Gagal memperbarui agenda');
    }
    setIsSyncing(false); 
  };

  const handleDeleteVoting = async (voteId) => { if(window.confirm(`Hapus voting secara permanen?`)) { setIsSyncing(true); await db.ref(`artifacts/${APP_ID}/public/data/votings/${voteId}`).remove(); showToast('success', 'Agenda dihapus'); setIsSyncing(false); } };
  const handleResetVoting = async (voteId) => { if(window.confirm(`Hapus semua suara yang sudah masuk ke kotak ini?`)) { setIsSyncing(true); await db.ref(`artifacts/${APP_ID}/public/data/votings/${voteId}/votes`).remove(); showToast('success', 'Data suara direset'); setIsSyncing(false); } };

  // ================= SISTEM =================
  const handleResetAll = async () => { 
    if(window.confirm("Yakin format/kosongkan SELURUH DATABASE? Ini tidak bisa di-undo!")) { 
      setIsSyncing(true); 
      await db.ref(`artifacts/${APP_ID}/public/data/tasks`).remove(); 
      await db.ref(`artifacts/${APP_ID}/public/data/votings`).remove(); 
      await db.ref(`artifacts/${APP_ID}/public/data/attendance_events`).remove(); 
      await db.ref(`artifacts/${APP_ID}/public/data/attendance_records`).remove(); 
      showToast('success', 'Seluruh database dikosongkan'); setIsSyncing(false); 
    } 
  };

  return (
    <div className="animate-slide-up space-y-5 pb-10 relative">
      {/* TOAST NOTIFIKASI */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[9999] animate-slide-up w-[90%] max-w-sm">
          <div className={`px-4 py-2.5 rounded-2xl shadow-xl font-black text-xs flex items-center justify-center gap-2 text-white text-center ${toast.type === 'success' ? 'bg-status-selesai' : 'bg-red-500'}`}>
            <i className={`fa-solid ${toast.type === 'success' ? 'fa-check-circle' : 'fa-xmark-circle'} text-base shrink-0`}></i> 
            <span>{toast.message || (toast.type === 'success' ? 'BERHASIL' : 'GAGAL')}</span>
          </div>
        </div>
      )}

      {/* HEADER SUPER ADMIN */}
      <div className="flex justify-between items-center bg-white p-4 rounded-3xl border border-slate-100 shadow-soft">
        <div>
          <h3 className="text-xl font-black text-midnight tracking-tight">Super Admin Panel</h3>
          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Pusat Kendali Sistem</p>
        </div>
        <button onClick={() => { setIsAdminLogged(false); sessionStorage.removeItem('adminAuth'); }} className="bg-red-50 border border-red-200 text-red-500 font-bold px-3.5 py-1.5 rounded-full shadow-sm text-xs flex items-center gap-1.5 hover:bg-red-100 transition-colors outline-none cursor-pointer">
          <i className="fa-solid fa-power-off"></i> Keluar
        </button>
      </div>

      {/* NAVIGASI SUB-MENU TAB ADMIN */}
      <div className="flex bg-white rounded-2xl p-1.5 shadow-soft border border-slate-100 gap-1 overflow-x-auto hide-scrollbar">
        <button onClick={() => setActiveSubTab('tugas')} className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap outline-none cursor-pointer ${activeSubTab === 'tugas' ? 'bg-midnight text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'}`}>
          <i className="fa-solid fa-list-check"></i> Tugas
        </button>
        <button onClick={() => setActiveSubTab('voting')} className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap outline-none cursor-pointer ${activeSubTab === 'voting' ? 'bg-midnight text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'}`}>
          <i className="fa-solid fa-check-to-slot"></i> Voting & Iuran
        </button>
        <button onClick={() => setActiveSubTab('absensi')} className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap outline-none cursor-pointer ${activeSubTab === 'absensi' ? 'bg-midnight text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'}`}>
          <i className="fa-solid fa-clipboard-user"></i> Absensi
        </button>
        <button onClick={() => setActiveSubTab('rekap')} className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap outline-none cursor-pointer ${activeSubTab === 'rekap' ? 'bg-midnight text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'}`}>
          <i className="fa-solid fa-chart-line text-emerald-400"></i> Rekap
        </button>
        <button onClick={() => setActiveSubTab('sistem')} className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap outline-none cursor-pointer ${activeSubTab === 'sistem' ? 'bg-midnight text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'}`}>
          <i className="fa-solid fa-database text-blue-400"></i> DB
        </button>
      </div>

      {/* ==================== SUB-MENU REKAP (IURAN/SUMBANGAN & KINERJA) ==================== */}
      {activeSubTab === 'rekap' && (
        <div className="space-y-6 animate-fade-in">
          {/* SWITCHER JENIS REKAP */}
          <div className="flex bg-white p-1.5 rounded-2xl border border-slate-200 shadow-2xs gap-1.5">
            <button
              type="button"
              onClick={() => setRekapMode('iuran')}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                rekapMode === 'iuran'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <i className="fa-solid fa-hand-holding-dollar"></i> Rekap Iuran, Sumbangan & Pendataan
            </button>
            <button
              type="button"
              onClick={() => setRekapMode('kinerja')}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                rekapMode === 'kinerja'
                  ? 'bg-midnight text-white shadow-md'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <i className="fa-solid fa-medal text-yellow-400"></i> Rekap Kinerja & Ranking
            </button>
          </div>

          {/* 1. TAMPILAN REKAP IURAN, SUMBANGAN & PENDATAAN */}
          {rekapMode === 'iuran' && (
            <div className="space-y-5 animate-fade-in">
              {/* BANNER PILIH AGENDA & LAPORAN */}
              <div className="bg-gradient-to-br from-emerald-600 via-teal-700 to-slate-900 rounded-3xl shadow-soft p-5 text-white relative overflow-hidden">
                <i className="fa-solid fa-file-invoice-dollar absolute -right-4 -bottom-4 text-8xl opacity-10 pointer-events-none"></i>
                <div className="relative z-10 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="font-black text-lg flex items-center gap-2">
                        <i className="fa-solid fa-sack-dollar text-yellow-300"></i> Rekapitulasi Iuran, Sumbangan & Pendataan
                      </h4>
                      <p className="text-xs font-medium text-white/80">
                        Pilih agenda untuk melihat rekap setoran, status partisipasi SDM, edit nominal, serta cetak laporan lengkap.
                      </p>
                    </div>
                  </div>

                  {(!votings || votings.length === 0) ? (
                    <div className="bg-white/10 border border-white/20 rounded-2xl p-4 text-xs font-bold text-center">
                      Belum ada agenda Voting / Iuran / Sumbangan. Silakan buat terlebih dahulu di menu <strong>Voting & Iuran</strong>.
                    </div>
                  ) : (
                    <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center">
                      <select
                        value={selectedRekapVoteId}
                        onChange={(e) => setSelectedRekapVoteId(e.target.value)}
                        className="flex-1 bg-white text-midnight font-black text-xs rounded-xl px-4 py-3 outline-none cursor-pointer shadow-sm"
                      >
                        {[...votings]
                          .sort((a, b) => String(b.id).localeCompare(String(a.id)))
                          .map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.title} ({formatDateId(v.createdAt)})
                            </option>
                          ))}
                      </select>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleCopyIuranRekapWA}
                          className="flex-1 sm:flex-none bg-emerald-500 hover:bg-emerald-400 text-white font-black px-4 py-3 rounded-xl shadow-md transition-colors flex justify-center items-center gap-1.5 text-xs cursor-pointer"
                        >
                          <i className={`fa-solid ${copiedRekapWA ? 'fa-check' : 'fa-whatsapp'}`}></i>
                          {copiedRekapWA ? 'WA Tersalin!' : 'Salin Laporan WA'}
                        </button>

                        <button
                          type="button"
                          onClick={handleExportIuranRekapExcel}
                          className="flex-1 sm:flex-none bg-white/15 hover:bg-white/25 text-white border border-white/25 font-black px-4 py-3 rounded-xl transition-colors flex justify-center items-center gap-1.5 text-xs cursor-pointer"
                        >
                          <i className="fa-solid fa-file-excel text-emerald-300"></i> Export Excel
                        </button>

                        <button
                          type="button"
                          onClick={handleExportIuranRekapPDF}
                          className="flex-1 sm:flex-none bg-white text-midnight font-black px-5 py-3 rounded-xl shadow-md hover:bg-slate-100 transition-colors flex justify-center items-center gap-1.5 text-xs cursor-pointer"
                        >
                          <i className="fa-solid fa-file-pdf text-red-500"></i> Cetak PDF F4
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {activeRekapVote && (
                <>
                  {/* KARTU KPI RINGKASAN */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-white p-4 rounded-3xl shadow-soft border border-slate-100">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                        <span>Total Dana Terkumpul</span>
                        <i className="fa-solid fa-coins text-emerald-500"></i>
                      </div>
                      <div className="text-lg sm:text-xl font-black text-emerald-600 truncate">
                        {formatRupiah(iuranRekapSummary.grandTotalNominal)}
                      </div>
                      <div className="text-[10px] text-slate-400 font-bold mt-0.5">
                        Akumulasi nominal masuk
                      </div>
                    </div>

                    <div className="bg-white p-4 rounded-3xl shadow-soft border border-slate-100">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                        <span>Sudah Setor / Isi</span>
                        <i className="fa-solid fa-user-check text-blue-500"></i>
                      </div>
                      <div className="text-xl font-black text-midnight">
                        {iuranRekapSummary.respondedCount}{' '}
                        <span className="text-xs font-bold text-slate-400">/ {iuranRekapSummary.rows.length} SDM</span>
                      </div>
                      <div className="text-[10px] text-emerald-600 font-black mt-0.5">
                        {iuranRekapSummary.rows.length > 0
                          ? `${Math.round((iuranRekapSummary.respondedCount / iuranRekapSummary.rows.length) * 100)}% Partisipasi`
                          : '0% Partisipasi'}
                      </div>
                    </div>

                    <div className="bg-white p-4 rounded-3xl shadow-soft border border-slate-100">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                        <span>Belum Setor / Isi</span>
                        <i className="fa-solid fa-user-clock text-amber-500"></i>
                      </div>
                      <div className="text-xl font-black text-amber-600">
                        {iuranRekapSummary.unrespondedCount} <span className="text-xs font-bold text-slate-400">SDM</span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-bold mt-0.5">
                        Menunggu setoran / respon
                      </div>
                    </div>

                    <div className="bg-white p-4 rounded-3xl shadow-soft border border-slate-100">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                        <span>Total Item / Entri</span>
                        <i className="fa-solid fa-layer-group text-indigo-500"></i>
                      </div>
                      <div className="text-xl font-black text-midnight">
                        {iuranRekapSummary.grandTotalInput} <span className="text-xs font-bold text-slate-400">Item</span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-bold mt-0.5">
                        Dari {iuranRekapSummary.entriesCount} data masuk
                      </div>
                    </div>
                  </div>

                  {/* RINGKASAN REKAP PER KATEGORI / OPSI */}
                  <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
                    <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex items-center justify-between">
                      <span className="font-black text-midnight text-xs uppercase tracking-wider flex items-center gap-2">
                        <i className="fa-solid fa-chart-pie text-blue-600"></i> Ringkasan Per Kategori / Opsi
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs whitespace-nowrap">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-black text-[10px]">
                          <tr>
                            <th className="px-4 py-3 text-center w-12">No</th>
                            <th className="px-4 py-3">Kategori / Opsi Pilihan</th>
                            <th className="px-4 py-3 text-center">Jumlah SDM</th>
                            <th className="px-4 py-3 text-center">Total Input</th>
                            <th className="px-4 py-3 text-right">Total Nominal (Rp)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {iuranRekapSummary.optionBreakdown.map((item, idx) => (
                            <tr key={item.option} className="hover:bg-slate-50">
                              <td className="px-4 py-3 text-center font-bold text-slate-400">{idx + 1}</td>
                              <td className="px-4 py-3 font-black text-midnight">{item.option}</td>
                              <td className="px-4 py-3 text-center font-bold text-slate-600">{item.sdmCount} SDM</td>
                              <td className="px-4 py-3 text-center">
                                <span className="bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded font-black text-[10px]">
                                  {item.inputCount}x
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right font-black text-emerald-700">
                                {item.totalNominal > 0 ? formatRupiah(item.totalNominal) : '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-midnight text-white font-black text-xs">
                            <td colSpan="2" className="px-4 py-3 uppercase">TOTAL REKAPITULASI OPSI</td>
                            <td className="px-4 py-3 text-center">{iuranRekapSummary.respondedCount} SDM</td>
                            <td className="px-4 py-3 text-center">{iuranRekapSummary.grandTotalInput}x</td>
                            <td className="px-4 py-3 text-right text-emerald-300">
                              {formatRupiah(iuranRekapSummary.grandTotalNominal)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>

                  {/* BUKU REKAPITULASI SELURUH SDM */}
                  <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
                    <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="font-black text-midnight text-xs uppercase tracking-wider flex items-center gap-2">
                          <i className="fa-solid fa-users-rectangle text-emerald-600"></i> Buku Rekapitulasi Seluruh SDM
                        </span>
                        <p className="text-[10px] text-slate-400 font-bold mt-0.5">
                          Klik tombol Input / Edit untuk mencatat atau memperbarui setoran SDM secara langsung
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          placeholder="Cari nama / catatan..."
                          value={rekapSearch}
                          onChange={(e) => setRekapSearch(e.target.value)}
                          className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-midnight outline-none focus:border-blue-400"
                        />
                        <select
                          value={rekapStatusFilter}
                          onChange={(e) => setRekapStatusFilter(e.target.value)}
                          className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-midnight outline-none cursor-pointer"
                        >
                          <option value="ALL">Semua ({iuranRekapSummary.rows.length})</option>
                          <option value="SUDAH">Sudah Setor ({iuranRekapSummary.respondedCount})</option>
                          <option value="BELUM">Belum Setor ({iuranRekapSummary.unrespondedCount})</option>
                        </select>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs whitespace-nowrap">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-black text-[10px]">
                          <tr>
                            <th className="px-4 py-3.5 text-center w-10">No</th>
                            <th className="px-4 py-3.5">Nama SDM</th>
                            <th className="px-4 py-3.5">Kategori / Pilihan</th>
                            <th className="px-4 py-3.5 text-right">Nominal (Rp)</th>
                            <th className="px-4 py-3.5 text-center">Status</th>
                            <th className="px-4 py-3.5">Keterangan / Catatan</th>
                            <th className="px-4 py-3.5 text-center">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredIuranRows.length === 0 ? (
                            <tr>
                              <td colSpan="7" className="text-center py-8 font-bold text-slate-400">
                                Tidak ada data SDM yang sesuai filter.
                              </td>
                            </tr>
                          ) : (
                            filteredIuranRows.map((row, idx) => (
                              <tr
                                key={row.name}
                                className={`transition-colors ${
                                  row.hasResponded ? 'hover:bg-slate-50' : 'bg-amber-50/40 hover:bg-amber-50/70'
                                }`}
                              >
                                <td className="px-4 py-3 text-center font-bold text-slate-400">{idx + 1}</td>
                                <td className="px-4 py-3 font-black text-midnight">
                                  <div>{row.name}</div>
                                  {row.lastVotedAt && (
                                    <div className="text-[9px] text-slate-400 font-medium">
                                      {formatIndonesianDateTime(row.lastVotedAt)}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  {row.optionsList.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {row.optionsList.map((o, i) => (
                                        <span
                                          key={i}
                                          className="bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded font-bold text-[10px]"
                                        >
                                          {o}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-300">-</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right font-black text-emerald-700">
                                  {row.totalNominal > 0 ? formatRupiah(row.totalNominal) : <span className="text-slate-300 font-normal">-</span>}
                                </td>
                                <td className="px-4 py-3 text-center">
                                  {row.hasResponded ? (
                                    <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded-full font-black text-[10px]">
                                      {row.paymentStatus}
                                    </span>
                                  ) : (
                                    <span className="bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-1 rounded-full font-black text-[10px]">
                                      Belum Setor
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-slate-600 font-medium">
                                  {row.notes || <span className="text-slate-300">-</span>}
                                </td>
                                <td className="px-4 py-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRekapEditModal(row)}
                                    className="bg-midnight hover:bg-blue-600 text-white font-black text-[10px] px-3 py-1.5 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                                  >
                                    <i className="fa-solid fa-pen-to-square"></i> {row.hasResponded ? 'Edit' : 'Input'}
                                  </button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="bg-midnight text-white font-black text-xs">
                            <td colSpan="3" className="px-4 py-3.5 uppercase">
                              GRAND TOTAL ({iuranRekapSummary.respondedCount} DARI {iuranRekapSummary.rows.length} SDM)
                            </td>
                            <td className="px-4 py-3.5 text-right text-emerald-300 text-sm">
                              {formatRupiah(iuranRekapSummary.grandTotalNominal)}
                            </td>
                            <td colSpan="3" className="px-4 py-3.5 text-right text-[10px] text-slate-300">
                              Total Item: {iuranRekapSummary.grandTotalInput}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 2. TAMPILAN REKAP KINERJA & RANKING */}
          {rekapMode === 'kinerja' && (
            <div className="space-y-6 animate-fade-in">
              <div className="bg-gradient-to-br from-emerald-600 to-teal-800 rounded-3xl shadow-soft p-5 text-white relative overflow-hidden">
                 <i className="fa-solid fa-ranking-star absolute -right-4 -bottom-4 text-8xl opacity-10"></i>
                 <div className="relative z-10">
                    <h4 className="font-black text-lg mb-2 flex items-center gap-2">
                      <i className="fa-solid fa-medal text-yellow-300"></i> Rekapitulasi & Ranking Kinerja
                    </h4>
                    <p className="text-xs font-bold text-white/80 mb-5">
                      Sistem scoring otomatis: Tugas (Selesai +20, Kurang +10), Absen (Hadir +10, Izin/Sakit +5), Voting (Ikut +5). 
                    </p>
                    
                    <div className="flex flex-col sm:flex-row gap-3 items-center">
                      <select value={rekapPeriod} onChange={e => setRekapPeriod(e.target.value)} className="w-full sm:w-auto bg-white/10 border border-white/20 text-white font-bold text-xs rounded-xl px-4 py-2.5 outline-none cursor-pointer">
                        <option value="all" className="text-midnight">Semua Waktu (All-time)</option>
                        <option value="1m" className="text-midnight">1 Bulan Terakhir</option>
                        <option value="3m" className="text-midnight">3 Bulan Terakhir</option>
                        <option value="6m" className="text-midnight">6 Bulan Terakhir</option>
                        <option value="1y" className="text-midnight">1 Tahun Terakhir</option>
                      </select>
                      
                      <button onClick={handleExportRekapPDF} className="w-full sm:w-auto bg-white text-emerald-700 font-black px-6 py-2.5 rounded-xl shadow-md hover:bg-emerald-50 transition-colors flex justify-center items-center gap-2 text-xs outline-none cursor-pointer">
                        <i className="fa-solid fa-file-pdf text-red-500"></i> Cetak Rekap PDF F4
                      </button>
                    </div>
                 </div>
              </div>

              <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
                 <div className="p-0 overflow-x-auto">
                   <table className="w-full text-left text-xs whitespace-nowrap">
                     <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-black">
                       <tr>
                         <th className="px-4 py-4 text-center">Rank</th>
                         <th className="px-4 py-4">Nama SDM PKH</th>
                         <th className="px-4 py-4 text-center">Absensi<br/><span className="text-[9px] text-slate-400">H/I/S/A</span></th>
                         <th className="px-4 py-4 text-center">Tugas Kinerja<br/><span className="text-[9px] text-slate-400">Selesai/Kurang/Tidak</span></th>
                         <th className="px-4 py-4 text-center">Voting<br/><span className="text-[9px] text-slate-400">Ikut/Abstain</span></th>
                         <th className="px-4 py-4 text-center">Skor Akhir</th>
                       </tr>
                     </thead>
                     <tbody className="divide-y divide-slate-100">
                       {(getRekapData() || []).length === 0 ? (
                         <tr><td colSpan="6" className="text-center py-6 font-bold text-slate-400">Belum ada data tersedia.</td></tr>
                       ) : (
                         getRekapData().map((d, index) => (
                           <tr key={index} className="hover:bg-slate-50 transition-colors">
                             <td className="px-4 py-3 text-center">
                               {index === 0 ? <i className="fa-solid fa-medal text-yellow-400 text-xl drop-shadow-md"></i> :
                                index === 1 ? <i className="fa-solid fa-medal text-slate-300 text-xl drop-shadow-md"></i> :
                                index === 2 ? <i className="fa-solid fa-medal text-amber-600 text-xl drop-shadow-md"></i> :
                                <span className="font-black text-slate-400">{index + 1}</span>}
                             </td>
                             <td className="px-4 py-3 font-bold text-midnight">
                               {d.name} <span className="text-[9px] text-slate-400 ml-1">({d.lpStr || '?'})</span>
                             </td>
                             <td className="px-4 py-3 text-center font-bold">
                               <span className="text-emerald-500">{d.abs.h}</span> / <span className="text-blue-500">{d.abs.i}</span> / <span className="text-orange-400">{d.abs.s}</span> / <span className="text-red-500">{d.abs.a}</span>
                             </td>
                             <td className="px-4 py-3 text-center font-bold">
                               <span className="text-emerald-500">{d.tsk.sel}</span> / <span className="text-orange-400">{d.tsk.kur}</span> / <span className="text-red-500">{d.tsk.tid}</span>
                             </td>
                             <td className="px-4 py-3 text-center font-bold">
                               <span className="text-status-selesai">{d.vts.v}</span> / <span className="text-slate-400">{d.vts.x}</span>
                             </td>
                             <td className="px-4 py-3 text-center">
                               <span className="bg-midnight text-white px-3 py-1 rounded-full font-black drop-shadow-sm">{d.score}</span>
                             </td>
                           </tr>
                         ))
                       )}
                     </tbody>
                   </table>
                 </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== SUB-MENU TUGAS ==================== */}
      {activeSubTab === 'tugas' && (
        <div className="space-y-6 animate-fade-in">
          <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
            <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex items-center gap-2">
              <i className="fa-solid fa-square-plus text-status-selesai"></i> 
              <span className="font-black text-midnight text-sm uppercase tracking-wider">Tambah Tugas Baru</span>
            </div>
            <div className="p-5 space-y-6">
               <form onSubmit={handleAddManual} className="space-y-4">
                  <h6 className="font-bold text-midnight text-xs uppercase tracking-wider border-b border-slate-100 pb-2">Input Manual & Multi-Target</h6>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Nama Kegiatan</label>
                    <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight shadow-inner" value={newTask.taskName} onChange={e => setNewTask({...newTask, taskName: e.target.value})} placeholder="Contoh: Entry Data PKH" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Tugaskan Ke</label>
                    <input list="emp-list" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight shadow-inner cursor-pointer" value={newTask.picId} onChange={e => setNewTask({...newTask, picId: e.target.value})} placeholder="Ketik nama atau pilih opsi..." />
                    <datalist id="emp-list"><option value="all">🚀 SEMUA PEGAWAI SEKALIGUS</option>{(employees || []).map(emp => <option key={emp.id} value={emp.name} />)}</datalist>
                  </div>
                  
                  {newTask.picId === 'all' ? (
                    <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 space-y-3">
                      <label className="block text-[10px] font-bold text-blue-800 uppercase">Set Target Beban Masing-Masing (Wajib Isi Angka &gt; 0)</label>
                      {(employees || []).map(emp => (
                        <div key={emp.id} className="flex justify-between items-center gap-3 bg-white p-2 rounded-lg border border-slate-100 shadow-sm">
                          <span className="text-xs font-bold text-midnight pl-1 truncate w-24">{emp.name}</span>
                          <input type="number" min="0" placeholder="Target Angka" className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 w-full text-xs font-bold outline-none text-center" value={newTask.multiTargets[emp.id] || ''} onChange={e => setNewTask({...newTask, multiTargets: {...newTask.multiTargets, [emp.id]: e.target.value}})} />
                        </div>
                      ))}
                      <div className="pt-2">
                        <label className="block text-[10px] font-bold text-blue-800 uppercase mb-1">Tenggat Waktu Bersama</label>
                        <input type="date" required className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none cursor-pointer" value={newTask.deadline} onChange={e => setNewTask({...newTask, deadline: e.target.value})} />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Target Angka</label><input type="number" required min="1" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none text-center shadow-inner" value={newTask.target} onChange={e => setNewTask({...newTask, target: e.target.value})} placeholder="0" /></div>
                      <div><label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Tenggat</label><input type="date" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none cursor-pointer" value={newTask.deadline} onChange={e => setNewTask({...newTask, deadline: e.target.value})} /></div>
                    </div>
                  )}
                  <button type="submit" disabled={isSyncing || !db} className="w-full bg-midnight text-white font-bold py-3 rounded-xl shadow-md active:scale-95 transition-all outline-none cursor-pointer flex justify-center items-center gap-2">
                    {isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</> : <><i className="fa-solid fa-plus"></i> Simpan Tugas Baru</>}
                  </button>
               </form>
               <div className="border-t border-slate-100 pt-6">
                 <h6 className="font-bold text-midnight text-xs uppercase tracking-wider border-b border-slate-100 pb-2 mb-3">Upload Massal via Excel</h6>
                 <div className="bg-gradient-to-br from-midnight to-midnight-light rounded-2xl p-5 text-white relative overflow-hidden shadow-glossy">
                   <i className="fa-solid fa-cloud-arrow-up absolute -right-6 -bottom-6 text-7xl opacity-10 text-white"></i>
                   <div className="relative z-10">
                     <p className="text-white/60 text-[10px] font-bold mb-3 uppercase tracking-wide">Format: .xlsx atau .csv (Kolom A-D)</p>
                     <div className="flex gap-2">
                       <button onClick={() => { fileInputRef.current.value = ''; downloadExcelTemplate(); }} className="flex-1 bg-white/10 hover:bg-white/20 text-white border border-white/20 font-bold py-2.5 rounded-xl text-xs transition-colors flex items-center justify-center gap-2 backdrop-blur-md outline-none cursor-pointer">
                         <i className="fa-solid fa-download"></i> Template
                       </button>
                       <input type="file" accept=".xlsx, .csv" ref={fileInputRef} onChange={handleExcelUpload} className="hidden" />
                       <button onClick={() => fileInputRef.current.click()} disabled={isSyncing || !db} className="flex-[2] bg-white text-midnight font-black py-2.5 rounded-xl shadow-soft hover:bg-slate-50 transition-colors flex justify-center items-center gap-2 text-xs outline-none cursor-pointer">
                          {isSyncing ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-file-excel text-emerald-500"></i>} Upload File
                       </button>
                     </div>
                   </div>
                 </div>
               </div>
            </div>
          </div>
          <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
             <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex items-center gap-2"><i className="fa-solid fa-pen-ruler text-status-proses"></i> <span className="font-black text-midnight text-sm uppercase tracking-wider">Daftar Kelola Data Tugas</span></div>
             <div className="p-5 space-y-4">
                {(groupedTasks?.length || 0) === 0 && <p className="text-center py-6 text-slate-400 font-bold text-sm bg-slate-50 rounded-xl">Database tugas kosong.</p>}
                <div className="space-y-3">
                  {(groupedTasks || []).map(g => (
                    <details key={g.taskName} className="group bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden [&_summary::-webkit-details-marker]:hidden">
                      <summary className="p-4 font-bold text-midnight flex justify-between items-center cursor-pointer select-none outline-none">
                        <span className="flex items-center gap-3">
                          <i className="fa-solid fa-folder text-status-selesai group-open:text-status-proses transition-colors text-lg"></i> 
                          <span className="truncate max-w-[130px] sm:max-w-xs">{g.taskName}</span>
                          <span className="bg-midnight text-white text-[10px] px-2 py-0.5 rounded-md">{g.assignees?.length || 0}</span>
                        </span>
                        <div className="flex gap-1.5">
                          <button onClick={(e) => { e.preventDefault(); handleResetGroupProgress(g.taskName); }} className="bg-white border border-slate-200 text-orange-500 hover:bg-orange-50 w-8 h-8 rounded-lg flex justify-center items-center transition-colors shadow-sm outline-none cursor-pointer"><i className="fa-solid fa-rotate-left"></i></button>
                          <button onClick={(e) => { e.preventDefault(); setEditModal({ isOpen: true, type: 'group', oldTaskName: g.taskName, data: { taskName: g.taskName, deadline: g.deadline } }); }} className="bg-white border border-slate-200 text-status-selesai hover:bg-blue-50 w-8 h-8 rounded-lg flex justify-center items-center transition-colors shadow-sm outline-none cursor-pointer"><i className="fa-solid fa-pen"></i></button>
                          <button onClick={(e) => { e.preventDefault(); handleDeleteGroup(g.taskName); }} className="bg-white border border-red-200 text-red-500 hover:bg-red-50 w-8 h-8 rounded-lg flex justify-center items-center transition-colors shadow-sm outline-none cursor-pointer"><i className="fa-solid fa-trash"></i></button>
                        </div>
                      </summary>
                      <div className="px-4 pb-4 pt-1 space-y-2 border-t border-slate-200/60 mt-1">
                        {(g.assignees || []).map(a => {
                          const today = new Date().toISOString().split('T')[0];
                          const progresHariIni = (a.daily && a.daily[today]) ? a.daily[today] : 0;
                          return (
                            <div key={a.id} className="flex justify-between items-center bg-white border border-slate-100 p-3 rounded-xl shadow-sm">
                              <div className="flex-1">
                                <div className="text-xs font-bold text-midnight flex items-center gap-2"><i className="fa-solid fa-user-tag text-slate-300"></i> {a.picId}</div>
                                <div className="text-[10px] text-slate-400 font-bold mt-1">Trg: <span className="text-midnight">{a.target}</span> | Capaian: <span className="text-status-selesai">{a.progress}</span>{progresHariIni > 0 && <span className="text-yellow-600 ml-1 bg-yellow-50 px-1 rounded border border-yellow-100">(+{progresHariIni} hari ini)</span>}</div>
                              </div>
                              <div className="flex gap-1.5">
                                <button onClick={(e) => { e.preventDefault(); handleResetIndividualProgress(a.id); }} className="bg-orange-50 text-orange-500 border border-orange-200 w-8 h-8 rounded-full flex items-center justify-center hover:bg-orange-100 transition-colors outline-none cursor-pointer"><i className="fa-solid fa-rotate-left text-[10px]"></i></button>
                                <button onClick={(e) => { e.preventDefault(); setEditModal({ isOpen: true, type: 'individual', data: { id: a.id, taskName: a.taskName, picId: a.picId, target: a.target, progress: a.progress, deadline: a.deadline } })}} className="bg-slate-50 text-status-selesai border border-slate-200 w-8 h-8 rounded-full flex items-center justify-center hover:bg-blue-50 transition-colors outline-none cursor-pointer"><i className="fa-solid fa-pen text-[10px]"></i></button>
                                <button onClick={(e) => { e.preventDefault(); handleDeletePerson(a.id); }} className="bg-red-50 text-red-500 border border-red-100 w-8 h-8 rounded-full flex items-center justify-center hover:bg-red-100 transition-colors outline-none cursor-pointer"><i className="fa-solid fa-xmark text-sm"></i></button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  ))}
                </div>
             </div>
          </div>
        </div>
      )}

      {/* ==================== SUB-MENU VOTING & IURAN / SUMBANGAN ==================== */}
      {activeSubTab === 'voting' && (
        <div className="space-y-6 animate-fade-in">
           <div className="bg-gradient-to-br from-indigo-600 to-blue-800 rounded-3xl shadow-soft p-5 text-white relative overflow-hidden">
            <i className="fa-solid fa-check-to-slot absolute -right-4 -bottom-4 text-8xl opacity-10"></i>
            <div className="relative z-10">
              <h4 className="font-black text-lg mb-4 flex items-center gap-2">
                <i className="fa-solid fa-plus-circle text-yellow-400"></i> Buat Voting / Pendataan & Iuran Baru
              </h4>
              <form onSubmit={handleCreateVoting} className="space-y-4">
                 <div>
                    <label className="block text-[10px] font-bold text-white/70 mb-1 uppercase">Topik / Nama Voting / Iuran / Sumbangan</label>
                    <input type="text" required className="w-full bg-white/10 border border-white/20 rounded-xl px-3 py-2.5 text-sm font-bold text-white outline-none placeholder:text-white/30" value={voteTitle} onChange={e => setVoteTitle(e.target.value)} placeholder="Contoh: Sumbangan Duka / Iuran Baksos / Menu Makan" />
                 </div>
                 <div>
                    <label className="block text-[10px] font-bold text-white/70 mb-1 uppercase">Deskripsi / Keterangan Tambahan (Opsional)</label>
                    <input type="text" className="w-full bg-white/10 border border-white/20 rounded-xl px-3 py-2.5 text-sm font-bold text-white outline-none placeholder:text-white/30" value={voteDescription} onChange={e => setVoteDescription(e.target.value)} placeholder="Contoh: Sukarela / Transfer ke Bendahara..." />
                 </div>
                 <div>
                    <label className="block text-[10px] font-bold text-yellow-300 mb-1 uppercase"><i className="fa-solid fa-clock mr-1"></i> Batas Waktu Vote (Deadline)</label>
                    <input type="date" className="w-full bg-white/10 border border-white/20 rounded-xl px-3 py-2.5 text-sm font-bold text-white outline-none cursor-pointer" value={voteDeadline} onChange={e => setVoteDeadline(e.target.value)} />
                 </div>
                 <div>
                    <label className="block text-[10px] font-bold text-white/70 mb-1 uppercase">
                      Opsi / Kategori Pilihan {enableNominal ? '(Minimal 1 Kategori untuk Sumbangan/Iuran)' : '(Minimal 2 Opsi)'}
                    </label>
                    {(voteOptions || []).map((opt, idx) => (
                      <div key={idx} className="flex gap-2 mb-2">
                        <input type="text" required className="flex-1 bg-white/10 border border-white/20 rounded-xl px-3 py-2 text-sm font-bold text-white outline-none placeholder:text-white/30" value={opt} onChange={e => { const newArr = [...voteOptions]; newArr[idx] = e.target.value; setVoteOptions(newArr); }} placeholder={`Opsi ${idx+1} (Misal: Bisa tf atau cash)`} />
                        {(voteOptions?.length || 0) > 1 && (
                          <button type="button" onClick={() => setVoteOptions(voteOptions.filter((_, i) => i !== idx))} className="bg-red-500/20 text-red-200 border border-red-500/30 w-10 rounded-xl flex items-center justify-center outline-none cursor-pointer"><i className="fa-solid fa-trash text-xs"></i></button>
                        )}
                      </div>
                    ))}
                    <button type="button" onClick={() => setVoteOptions([...(voteOptions || []), ''])} className="text-xs font-bold text-yellow-300 mt-1 outline-none cursor-pointer"><i className="fa-solid fa-plus mr-1"></i> Tambah Opsi</button>
                 </div>

                 {/* PENGATURAN ATURAN LENGKAP (SINKRON DENGAN VotingMenu.jsx) */}
                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                   <div className="flex items-center gap-3 bg-white/5 p-3 rounded-xl border border-white/10">
                      <input type="checkbox" id="multiVote" checked={isMulti} onChange={e => setIsMulti(e.target.checked)} className="w-4 h-4 accent-blue-500 rounded outline-none cursor-pointer" />
                      <label htmlFor="multiVote" className="text-xs font-bold text-white cursor-pointer select-none">Boleh pilih lebih dari satu opsi (Multi Vote)</label>
                   </div>

                   <div className="flex items-center gap-3 bg-emerald-500/15 p-3 rounded-xl border border-emerald-400/30">
                      <input type="checkbox" id="enableNominal" checked={enableNominal} onChange={e => setEnableNominal(e.target.checked)} className="w-4 h-4 accent-emerald-400 rounded outline-none cursor-pointer" />
                      <label htmlFor="enableNominal" className="text-xs font-bold text-emerald-200 cursor-pointer select-none">Mode Sumbangan / Iuran (Input Nominal Rp)</label>
                   </div>

                   <div className="flex items-center gap-3 bg-white/5 p-3 rounded-xl border border-white/10">
                      <input type="checkbox" id="allowMultipleSubmissions" checked={allowMultipleSubmissions} onChange={e => setAllowMultipleSubmissions(e.target.checked)} className="w-4 h-4 accent-blue-500 rounded outline-none cursor-pointer" />
                      <label htmlFor="allowMultipleSubmissions" className="text-xs font-bold text-white cursor-pointer select-none">Mode Akumulasi (Bisa Input Berulang)</label>
                   </div>

                   <div className={`flex items-center gap-3 bg-white/5 p-3 rounded-xl border border-white/10 ${allowMultipleSubmissions ? 'opacity-40' : ''}`}>
                      <input type="checkbox" id="allowUpdate" checked={allowUpdate} disabled={allowMultipleSubmissions} onChange={e => setAllowUpdate(e.target.checked)} className="w-4 h-4 accent-amber-400 rounded outline-none cursor-pointer" />
                      <label htmlFor="allowUpdate" className="text-xs font-bold text-white cursor-pointer select-none">Bisa Edit / Perbarui Pilihan</label>
                   </div>
                 </div>

                 <button type="submit" disabled={isSyncing} className="w-full bg-white text-blue-900 font-black py-3 rounded-xl shadow-md active:scale-95 transition-all text-sm outline-none mt-2 cursor-pointer flex justify-center items-center gap-2">
                   {isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menerbitkan...</> : 'Terbitkan Agenda'}
                 </button>
              </form>
            </div>
          </div>

          <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
             <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex items-center justify-between">
               <div className="flex items-center gap-2">
                 <i className="fa-solid fa-check-to-slot text-status-proses"></i>
                 <span className="font-black text-midnight text-sm uppercase tracking-wider">Daftar Kelola Kotak Suara & Iuran</span>
               </div>
             </div>
             <div className="p-5 space-y-4">
               {(!votings || votings.length === 0) && <p className="text-center py-6 text-slate-400 font-bold text-sm bg-slate-50 rounded-xl">Belum ada voting terdaftar.</p>}
               <div className="space-y-3">
                 {(votings || []).map(v => {
                   const voteEntries = v.votes ? Object.values(v.votes) : [];
                   const totalNom = voteEntries.reduce((acc, item) => acc + (Number(item?.nominal) || 0), 0);
                   const isAcc = v.allowMultipleSubmissions || v.allowMultiple;
                   return (
                   <div key={v.id} className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-slate-50 border border-slate-200 p-4 rounded-2xl shadow-sm gap-3">
                     <div>
                       <h5 className="font-bold text-midnight text-sm">{v.title}</h5>
                       <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 font-bold mt-1 uppercase tracking-wider">
                         <span>{v.isMulti ? 'Multi Vote' : 'Single Vote'} • {voteEntries.length} Data</span>
                         {v.enableNominal && (
                           <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded">Sumbangan/Iuran</span>
                         )}
                         {isAcc && (
                           <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded">Akumulasi</span>
                         )}
                         {totalNom > 0 && (
                           <span className="bg-emerald-600 text-white px-2 py-0.5 rounded font-black">
                             {formatRupiah(totalNom)}
                           </span>
                         )}
                       </div>
                     </div>
                     <div className="flex gap-1.5 shrink-0">
                       <button
                         type="button"
                         onClick={() => {
                           setSelectedRekapVoteId(String(v.id));
                           setRekapMode('iuran');
                           setActiveSubTab('rekap');
                         }}
                         title="Lihat Rekap & Laporan"
                         className="bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 px-2.5 h-8 rounded-lg flex justify-center items-center gap-1 text-[10px] font-black transition-colors shadow-sm outline-none cursor-pointer"
                       >
                         <i className="fa-solid fa-file-invoice-dollar"></i> Rekap
                       </button>
                       <button onClick={(e) => { e.preventDefault(); handleResetVoting(v.id); }} className="bg-white border border-slate-200 text-orange-500 hover:bg-orange-50 w-8 h-8 rounded-lg flex justify-center items-center transition-colors shadow-sm outline-none cursor-pointer"><i className="fa-solid fa-rotate-left"></i></button>
                       <button
                         onClick={(e) => {
                           e.preventDefault();
                           setEditVoteModal({
                             isOpen: true,
                             id: v.id,
                             title: v.title,
                             description: v.description || '',
                             deadline: v.deadline || '',
                             options: v.options || [''],
                             isMulti: Boolean(v.isMulti),
                             allowMultipleSubmissions: Boolean(v.allowMultipleSubmissions || v.allowMultiple),
                             allowUpdate: v.allowUpdate !== undefined ? Boolean(v.allowUpdate) : true,
                             enableNominal: Boolean(v.enableNominal)
                           });
                         }}
                         className="bg-white border border-slate-200 text-status-selesai hover:bg-blue-50 w-8 h-8 rounded-lg flex justify-center items-center transition-colors shadow-sm outline-none cursor-pointer"
                       >
                         <i className="fa-solid fa-pen"></i>
                       </button>
                       <button onClick={(e) => { e.preventDefault(); handleDeleteVoting(v.id); }} className="bg-white border border-red-200 text-red-500 hover:bg-red-50 w-8 h-8 rounded-lg flex justify-center items-center transition-colors shadow-sm outline-none cursor-pointer"><i className="fa-solid fa-trash"></i></button>
                     </div>
                   </div>
                 )})}
               </div>
             </div>
          </div>
        </div>
      )}

      {/* ==================== SUB-MENU ABSENSI ==================== */}
      {activeSubTab === 'absensi' && (
        <div className="space-y-6 animate-fade-in">
          
          <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
            <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex items-center gap-2">
              <i className="fa-solid fa-signature text-status-selesai"></i> 
              <span className="font-black text-midnight text-sm uppercase tracking-wider">Kelola Pejabat TTD PDF</span>
            </div>
            <div className="p-5">
              <form onSubmit={handleAddSignature} className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
                 <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Jabatan</label>
                    <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight shadow-inner" value={newSig.jabatan} onChange={e => setNewSig({...newSig, jabatan: e.target.value})} placeholder="Cth: Kabid Linjamsos" />
                 </div>
                 <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Nama Pejabat</label>
                    <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight shadow-inner" value={newSig.nama} onChange={e => setNewSig({...newSig, nama: e.target.value})} placeholder="Nama & Gelar" />
                 </div>
                 <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">NIP</label>
                    <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight shadow-inner" value={newSig.nip} onChange={e => setNewSig({...newSig, nip: e.target.value})} placeholder="Nomor Induk Pegawai" />
                 </div>
                 <div className="md:col-span-3 mt-1">
                   <button type="submit" disabled={isSyncing} className="w-full bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200 font-black py-3 rounded-xl active:scale-95 transition-all outline-none cursor-pointer flex justify-center items-center gap-2 shadow-sm">
                      {isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</> : <><i className="fa-solid fa-plus"></i> Tambah Pejabat Baru</>}
                   </button>
                 </div>
              </form>

              <h6 className="font-bold text-slate-500 text-[10px] uppercase tracking-wider mb-2 border-b border-slate-100 pb-2">Daftar Pejabat Penandatangan</h6>
              <div className="space-y-3">
                {(signatures?.length || 0) === 0 && <p className="text-center text-xs font-bold text-slate-400 py-4">Belum ada pengaturan pejabat TTD.</p>}
                {(signatures || []).map(s => (
                  <div key={s.id} className={`flex flex-col sm:flex-row justify-between items-start sm:items-center p-4 rounded-2xl border transition-all ${activeSigId === s.id ? 'bg-emerald-50 border-emerald-200 shadow-sm' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="mb-3 sm:mb-0">
                      <h5 className={`font-black text-sm mb-0.5 ${activeSigId === s.id ? 'text-emerald-700' : 'text-midnight'}`}>{s.nama}</h5>
                      <p className="text-[10px] font-bold text-slate-500 uppercase">{s.jabatan} • NIP. {s.nip}</p>
                    </div>
                    <div className="flex gap-2 w-full sm:w-auto">
                      {activeSigId === s.id ? (
                        <span className="flex-1 sm:flex-none flex items-center justify-center gap-1 bg-emerald-500 text-white font-bold py-1.5 px-4 rounded-xl text-xs"><i className="fa-solid fa-check-circle"></i> Digunakan</span>
                      ) : (
                        <button onClick={() => handleActivateSignature(s.id)} className="flex-1 sm:flex-none bg-white text-emerald-600 border border-emerald-200 font-bold py-1.5 px-4 rounded-xl text-xs hover:bg-emerald-50 transition-colors outline-none cursor-pointer">Set Aktif</button>
                      )}
                      <button onClick={() => setEditSigModal({ isOpen: true, id: s.id, jabatan: s.jabatan, nama: s.nama, nip: s.nip })} className="bg-white text-status-selesai border border-slate-200 w-8 h-8 rounded-xl flex justify-center items-center hover:bg-blue-50 outline-none cursor-pointer shrink-0"><i className="fa-solid fa-pen text-[10px]"></i></button>
                      <button onClick={() => handleDeleteSignature(s.id)} className="bg-white text-red-500 border border-red-200 w-8 h-8 rounded-xl flex justify-center items-center hover:bg-red-50 outline-none cursor-pointer shrink-0"><i className="fa-solid fa-trash text-[10px]"></i></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
            <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex items-center gap-2">
              <i className="fa-solid fa-calendar-plus text-status-selesai"></i> 
              <span className="font-black text-midnight text-sm uppercase tracking-wider">Buat Kegiatan Absensi</span>
            </div>
            <div className="p-5">
              <form onSubmit={handleCreateAttendanceEvent} className="space-y-4">
                 <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Topik Kegiatan (cth: Rapat Koordinasi)</label>
                    <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight shadow-inner" value={absEventTitle} onChange={e => setAbsEventTitle(e.target.value)} />
                 </div>
                 
                 <div className="grid grid-cols-2 gap-3">
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Tanggal Pelaksanaan</label>
                      <input type="date" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none cursor-pointer" value={absEventDate} onChange={e => setAbsEventDate(e.target.value)} />
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Batas Waktu Absen (Jam)</label>
                      <input type="time" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none cursor-pointer" value={absEventTimeLimit} onChange={e => setAbsEventTimeLimit(e.target.value)} />
                   </div>
                 </div>

                 <div className="grid grid-cols-3 gap-3">
                   <div className="col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Tempat / Lokasi</label>
                      <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={absEventLocation} onChange={e => setAbsEventLocation(e.target.value)} />
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase" title="Tambahan baris kosong jika peserta kurang dari target">Target Min. Baris</label>
                      <input type="number" min="1" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none text-center shadow-inner" value={absEventMinRows} onChange={e => setAbsEventMinRows(e.target.value)} />
                   </div>
                 </div>
                 
                 <button type="submit" disabled={isSyncing} className="w-full bg-midnight text-white font-bold py-3 rounded-xl shadow-md active:scale-95 transition-all outline-none cursor-pointer flex justify-center items-center gap-2 mt-2">
                    {isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Memproses...</> : <><i className="fa-solid fa-plus"></i> Buka Form Absensi Pegawai</>}
                 </button>
              </form>
            </div>
          </div>

          <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
            <div className="bg-gradient-to-r from-midnight to-midnight-light p-4 px-5 flex justify-between items-center text-white">
              <span className="font-black text-sm uppercase tracking-wider flex items-center gap-2">
                <i className="fa-solid fa-clipboard-list text-status-selesai"></i> Rekapitulasi Daftar Hadir
              </span>
            </div>
            <div className="p-5 space-y-4">
              {(attendanceEvents?.length || 0) === 0 && <p className="text-center py-6 text-slate-400 font-bold text-sm bg-slate-50 rounded-xl">Belum ada kegiatan absensi dibuat.</p>}
              
              <div className="space-y-3">
                {(attendanceEvents || []).map(ev => {
                  const evIsExpired = new Date() > new Date(`${ev.date}T${ev.timeLimit || '23:59'}`);

                  return (
                  <div key={ev.id} className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-slate-50 border border-slate-200 p-4 rounded-2xl shadow-sm gap-3 relative overflow-hidden">
                    {evIsExpired && <div className="absolute left-0 top-0 bottom-0 w-1 bg-red-400"></div>}
                    <div className="flex-1 pl-1">
                      <h5 className="font-bold text-midnight text-sm mb-1">{ev.title}</h5>
                      <div className="text-[10px] text-slate-500 font-bold flex flex-wrap items-center gap-3">
                        <span><i className="fa-regular fa-calendar text-slate-400"></i> {formatDateId(ev.date)}</span>
                        <span><i className="fa-regular fa-clock text-slate-400"></i> {ev.timeLimit || '23:59'} {evIsExpired && <span className="text-red-500 ml-1">(Ditutup)</span>}</span>
                        <span><i className="fa-solid fa-location-dot text-slate-400"></i> {ev.location}</span>
                        <span><i className="fa-solid fa-table-list text-slate-400"></i> Min. {ev.minRows || 29} Baris</span>
                      </div>
                    </div>
                    
                    <div className="flex gap-1.5 w-full sm:w-auto">
                      <button onClick={() => handleExportPDF(ev)} className="flex-1 sm:flex-none bg-blue-50 text-blue-600 border border-blue-200 font-bold py-2 px-3 rounded-xl text-xs hover:bg-blue-100 transition-colors flex justify-center items-center gap-1.5 outline-none cursor-pointer">
                        <i className="fa-solid fa-file-pdf text-red-500"></i> Download PDF
                      </button>
                      <button onClick={() => setEditAbsEventModal({ isOpen: true, id: ev.id, title: ev.title, date: ev.date, timeLimit: ev.timeLimit, location: ev.location, minRows: ev.minRows || 29 })} className="bg-white text-status-selesai border border-slate-200 w-9 h-9 rounded-xl flex justify-center items-center hover:bg-blue-50 outline-none cursor-pointer shrink-0" title="Edit Kegiatan">
                        <i className="fa-solid fa-pen text-xs"></i>
                      </button>
                      <button onClick={() => handleDeleteAttendanceEvent(ev.id)} className="bg-red-50 text-red-500 border border-red-200 w-9 h-9 rounded-xl flex justify-center items-center hover:bg-red-100 outline-none cursor-pointer shrink-0" title="Hapus Rekaman Kegiatan">
                        <i className="fa-solid fa-trash text-xs"></i>
                      </button>
                    </div>
                  </div>
                )})}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUB-MENU 4: DB (GABUNGAN DATA SDM & SISTEM) ==================== */}
      {activeSubTab === 'sistem' && (
        <div className="space-y-6 animate-fade-in">
          
          {/* PANEL KELOLA DATABASE SDM */}
          <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
            <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-user-plus text-status-selesai"></i>
                <span className="font-black text-midnight text-sm uppercase tracking-wider">Kelola Database SDM</span>
              </div>
            </div>
            
            <div className="p-5 space-y-6">
              
              {/* UPLOAD EXCEL SDM */}
              <div className="bg-gradient-to-br from-blue-900 to-indigo-900 rounded-2xl p-5 text-white relative overflow-hidden shadow-md">
                 <i className="fa-solid fa-users-viewfinder absolute -right-4 -bottom-6 text-7xl opacity-10"></i>
                 <div className="relative z-10">
                   <h6 className="font-black text-sm mb-1"><i className="fa-solid fa-cloud-arrow-up mr-2 text-emerald-400"></i>Upload Database via Excel</h6>
                   <p className="text-white/70 text-[10px] font-bold mb-4">Format 3 Kolom: A (Nama Lengkap), B (L/P), C (Kecamatan)</p>
                   <div className="flex gap-2">
                     <input type="file" accept=".xlsx, .csv" ref={sdmFileInputRef} onChange={handleExcelUploadSDM} className="hidden" />
                     <button onClick={() => sdmFileInputRef.current.click()} disabled={isSyncing || !db} className="w-full bg-white text-blue-900 font-black py-2.5 rounded-xl shadow-soft hover:bg-blue-50 transition-colors flex justify-center items-center gap-2 text-xs outline-none cursor-pointer">
                        {isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Membaca File...</> : <><i className="fa-solid fa-file-excel text-emerald-500"></i> Upload File SDM</>}
                     </button>
                   </div>
                 </div>
              </div>

              <div className="relative flex py-1 items-center">
                <div className="flex-grow border-t border-slate-200"></div>
                <span className="flex-shrink-0 mx-4 text-slate-400 text-[10px] font-bold uppercase">Atau Input Manual</span>
                <div className="flex-grow border-t border-slate-200"></div>
              </div>

              <form onSubmit={handleAddEmployee} className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Nama Lengkap</label>
                  <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight shadow-inner" value={newEmp.name} onChange={e => setNewEmp({...newEmp, name: e.target.value})} placeholder="Ketik Nama" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">L/P (Gender)</label>
                  <select required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none cursor-pointer shadow-inner" value={newEmp.lp} onChange={e => setNewEmp({...newEmp, lp: e.target.value})}>
                    <option value="L">L (Laki-laki)</option>
                    <option value="P">P (Perempuan)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Kecamatan</label>
                  <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight shadow-inner" value={newEmp.kecamatan} onChange={e => setNewEmp({...newEmp, kecamatan: e.target.value})} placeholder="Asal Kecamatan" />
                </div>
                <div className="md:col-span-3 mt-1">
                   <button type="submit" disabled={isSyncing} className="w-full bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200 font-black py-3 rounded-xl active:scale-95 transition-all outline-none cursor-pointer flex justify-center items-center gap-2 shadow-sm">
                      {isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</> : <><i className="fa-solid fa-plus"></i> Tambah Manual</>}
                   </button>
                </div>
              </form>

              <div className="p-0 overflow-x-auto border border-slate-100 rounded-xl">
                <table className="w-full text-left text-xs whitespace-nowrap">
                   <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-black">
                     <tr>
                       <th className="px-4 py-3 text-center">No</th>
                       <th className="px-4 py-3">Nama SDM</th>
                       <th className="px-4 py-3 text-center">L/P</th>
                       <th className="px-4 py-3">Kecamatan</th>
                       <th className="px-4 py-3 text-center">Aksi</th>
                     </tr>
                   </thead>
                   <tbody className="divide-y divide-slate-100">
                     {(!employees || employees.length === 0) ? (
                        <tr><td colSpan="5" className="text-center py-6 font-bold text-slate-400">Database SDM Kosong</td></tr>
                     ) : (
                        employees.map((emp, index) => (
                          <tr key={emp.id || index} className="hover:bg-slate-50 transition-colors">
                            <td className="px-4 py-2 text-center font-bold text-slate-400">{index + 1}</td>
                            <td className="px-4 py-2 font-bold text-midnight">{emp.name}</td>
                            <td className="px-4 py-2 text-center font-bold text-slate-500">{emp.lp || emp.gender || '-'}</td>
                            <td className="px-4 py-2 font-bold text-slate-500">{emp.kecamatan || '-'}</td>
                            <td className="px-4 py-2 text-center flex justify-center gap-1.5">
                              <button onClick={() => setEditEmpModal({ isOpen: true, id: emp.id, name: emp.name, lp: emp.lp || emp.gender || 'L', kecamatan: emp.kecamatan || '' })} className="bg-slate-50 text-status-selesai border border-slate-200 w-7 h-7 rounded-lg flex justify-center items-center hover:bg-blue-50 outline-none cursor-pointer shrink-0"><i className="fa-solid fa-pen text-[10px]"></i></button>
                              <button onClick={() => handleDeleteEmployee(emp.id)} className="bg-red-50 text-red-500 border border-red-200 w-7 h-7 rounded-lg flex justify-center items-center hover:bg-red-100 outline-none cursor-pointer shrink-0"><i className="fa-solid fa-trash text-[10px]"></i></button>
                            </td>
                          </tr>
                        ))
                     )}
                   </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* PANEL PEMELIHARAAN SISTEM */}
          <div className="bg-white rounded-3xl shadow-soft border border-slate-100 overflow-hidden">
            <div className="bg-slate-50 border-b border-slate-100 p-4 px-5 flex items-center gap-2">
              <i className="fa-solid fa-gears text-midnight"></i> 
              <span className="font-black text-midnight text-sm uppercase tracking-wider">Pemeliharaan & Reset Sistem</span>
            </div>
            <div className="p-5 space-y-4">
               <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs font-bold text-slate-600 space-y-2">
                 <div className="flex justify-between"><span>Status Koneksi:</span><span className="text-emerald-600 font-black flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span> Connected (Realtime)</span></div>
                 <div className="flex justify-between"><span>Total Kegiatan Tugas:</span><span className="text-midnight font-black">{(groupedTasks || []).length} Group</span></div>
                 <div className="flex justify-between"><span>Total Event Voting:</span><span className="text-midnight font-black">{(votings || []).length} Topik</span></div>
                 <div className="flex justify-between"><span>Total Event Absensi:</span><span className="text-midnight font-black">{(attendanceEvents || []).length} Event</span></div>
                 <div className="flex justify-between"><span>Total Pejabat TTD:</span><span className="text-midnight font-black">{(signatures || []).length} Pejabat</span></div>
                 <div className="flex justify-between"><span>Total SDM Terdaftar:</span><span className="text-midnight font-black">{(employees || []).length} Orang</span></div>
               </div>
               <div className="border-t border-slate-100 pt-4">
                 <p className="text-[11px] font-bold text-red-500 mb-3"><i className="fa-solid fa-triangle-exclamation mr-1"></i> Perhatian: Tindakan ini akan menghapus seluruh data tugas, voting, dan absensi secara permanen.</p>
                 <button onClick={handleResetAll} disabled={isSyncing || !db} className="w-full bg-red-50 text-red-600 border border-red-200 font-black py-3.5 rounded-xl shadow-sm hover:bg-red-100 transition-colors flex justify-center items-center gap-2 outline-none cursor-pointer">
                   <i className="fa-solid fa-skull-crossbones"></i> FORMAT KOSONGKAN SELURUH DATABASE
                 </button>
               </div>
            </div>
          </div>

        </div>
      )}

      {/* ==================== MODAL INPUT / EDIT REKAP IURAN & SUMBANGAN ==================== */}
      {rekapEditModal.isOpen && activeRekapVote && (
        <div className="fixed inset-0 z-[9999] bg-midnight/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-slide-up max-h-[90vh] overflow-y-auto">
             <div className="bg-gradient-to-r from-emerald-600 to-teal-800 p-4 px-5 flex justify-between items-center text-white">
                <div>
                  <h3 className="font-black text-sm uppercase tracking-wider">
                    <i className="fa-solid fa-hand-holding-dollar mr-2 text-yellow-300"></i> Input / Edit Setoran Rekap
                  </h3>
                  <p className="text-[11px] font-bold text-emerald-100 mt-0.5">{rekapEditModal.sdmName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setRekapEditModal({ ...rekapEditModal, isOpen: false })}
                  className="opacity-70 hover:opacity-100 outline-none cursor-pointer"
                >
                  <i className="fa-solid fa-xmark text-xl"></i>
                </button>
             </div>
             <div className="p-6">
                <form onSubmit={handleSaveRekapIuran} className="space-y-4">
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1.5 uppercase">1. Kategori / Pilihan Opsi</label>
                      <div className="flex flex-wrap gap-1.5">
                        {(activeRekapVote.options || []).map(opt => {
                          const isSelected = rekapEditModal.options.includes(opt);
                          return (
                            <button
                              type="button"
                              key={opt}
                              onClick={() => {
                                if (!activeRekapVote.isMulti) {
                                  setRekapEditModal({ ...rekapEditModal, options: [opt] });
                                } else {
                                  const next = isSelected
                                    ? rekapEditModal.options.filter(o => o !== opt)
                                    : [...rekapEditModal.options, opt];
                                  setRekapEditModal({ ...rekapEditModal, options: next });
                                }
                              }}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                   </div>

                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">2. Nominal Iuran / Sumbangan (Rp)</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Contoh: 50000"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-black text-midnight outline-none focus:ring-1 focus:ring-emerald-500"
                        value={rekapEditModal.nominal}
                        onChange={e => setRekapEditModal({ ...rekapEditModal, nominal: e.target.value })}
                      />
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {[10000, 20000, 50000, 100000, 200000].map(preset => (
                          <button
                            type="button"
                            key={preset}
                            onClick={() => setRekapEditModal({ ...rekapEditModal, nominal: String(preset) })}
                            className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-black px-2 py-1 rounded-lg cursor-pointer"
                          >
                            {formatRupiah(preset)}
                          </button>
                        ))}
                      </div>
                   </div>

                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">3. Status Setoran</label>
                      <select
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-midnight outline-none cursor-pointer"
                        value={rekapEditModal.paymentStatus}
                        onChange={e => setRekapEditModal({ ...rekapEditModal, paymentStatus: e.target.value })}
                      >
                        <option value="Lunas / Sudah Setor">Lunas / Sudah Setor</option>
                        <option value="Titip / Sebagian">Titip / Sebagian</option>
                        <option value="Tercatat">Tercatat (Non-Nominal)</option>
                        <option value="Belum Setor">Belum Setor</option>
                      </select>
                   </div>

                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">4. Keterangan / Catatan</label>
                      <input
                        type="text"
                        placeholder="Misal: Transfer BRI / Tunai / Titip..."
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-midnight outline-none"
                        value={rekapEditModal.note}
                        onChange={e => setRekapEditModal({ ...rekapEditModal, note: e.target.value })}
                      />
                   </div>

                   <div className="pt-2">
                     <button
                       type="submit"
                       disabled={isSyncing || rekapEditModal.options.length === 0}
                       className="w-full bg-emerald-600 text-white font-bold py-3 rounded-xl shadow-md active:scale-95 transition-all text-sm outline-none flex justify-center items-center gap-2 cursor-pointer disabled:opacity-50"
                     >
                       {isSyncing ? (
                         <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</>
                       ) : (
                         <><i className="fa-solid fa-floppy-disk"></i> Simpan Data Rekap</>
                       )}
                     </button>
                   </div>
                </form>
             </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL EDIT DATA SDM ==================== */}
      {editEmpModal.isOpen && (
        <div className="fixed inset-0 z-[9999] bg-midnight/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-slide-up">
             <div className="bg-gradient-to-r from-midnight to-midnight-light p-4 px-5 flex justify-between items-center text-white">
                <h3 className="font-black text-sm uppercase tracking-wider"><i className="fa-solid fa-pen-to-square mr-2 text-status-selesai"></i> Edit Data SDM</h3>
                <button type="button" onClick={() => setEditEmpModal({isOpen: false, id:null, name:'', lp:'L', kecamatan:''})} className="opacity-70 hover:opacity-100 outline-none cursor-pointer"><i className="fa-solid fa-xmark text-xl"></i></button>
             </div>
             <div className="p-6">
                <form onSubmit={handleEditEmployee} className="space-y-4">
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Nama Lengkap</label>
                      <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight" value={editEmpModal.name} onChange={e => setEditEmpModal({...editEmpModal, name: e.target.value})} />
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">L/P (Gender)</label>
                      <select required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none cursor-pointer focus:ring-1 focus:ring-midnight" value={editEmpModal.lp} onChange={e => setEditEmpModal({...editEmpModal, lp: e.target.value})}>
                        <option value="L">L (Laki-laki)</option>
                        <option value="P">P (Perempuan)</option>
                      </select>
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Kecamatan</label>
                      <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none focus:ring-1 focus:ring-midnight" value={editEmpModal.kecamatan} onChange={e => setEditEmpModal({...editEmpModal, kecamatan: e.target.value})} />
                   </div>
                   <div className="pt-2"><button type="submit" disabled={isSyncing} className="w-full bg-status-selesai text-white font-bold py-3 rounded-xl shadow-md active:scale-95 transition-all text-sm outline-none flex justify-center items-center gap-2 cursor-pointer">{isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</> : <><i className="fa-solid fa-floppy-disk"></i> Simpan Perubahan</>}</button></div>
                </form>
             </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL EDIT TUGAS ==================== */}
      {editModal.isOpen && (
        <div className="fixed inset-0 z-[9999] bg-midnight/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-slide-up">
             <div className="bg-gradient-to-r from-midnight to-midnight-light p-4 px-5 flex justify-between items-center text-white">
                <h3 className="font-black text-sm uppercase tracking-wider"><i className="fa-solid fa-pen-to-square mr-2 text-status-selesai"></i> {editModal.type === 'group' ? 'Edit Grup Kegiatan' : 'Bypass Edit Data'}</h3>
                <button type="button" onClick={() => setEditModal({isOpen: false, type:'', data:{}, oldTaskName:''})} className="opacity-70 hover:opacity-100 outline-none cursor-pointer"><i className="fa-solid fa-xmark text-xl"></i></button>
             </div>
             <div className="p-6">
                <form onSubmit={handleSaveEdit} className="space-y-4">
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Nama Kegiatan</label>
                      <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editModal.data.taskName} onChange={e => setEditModal({...editModal, data: {...editModal.data, taskName: e.target.value}})} />
                   </div>
                   {editModal.type === 'individual' && (
                     <>
                       <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Nama Pegawai / PIC</label>
                          <input type="text" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editModal.data.picId} onChange={e => setEditModal({...editModal, data: {...editModal.data, picId: e.target.value}})} />
                       </div>
                       <div className="grid grid-cols-2 gap-3">
                         <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Target Angka</label>
                            <input type="number" required min="1" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none text-center" value={editModal.data.target} onChange={e => setEditModal({...editModal, data: {...editModal.data, target: e.target.value}})} />
                         </div>
                         <div>
                            <label className="flex justify-between items-center text-[10px] font-bold text-slate-500 mb-1 uppercase"><span>Capaian</span><button type="button" onClick={() => setEditModal({...editModal, data: {...editModal.data, progress: 0}})} className="text-orange-500 hover:text-orange-600 outline-none cursor-pointer">Reset 0</button></label>
                            <input type="number" required min="0" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-black text-status-selesai outline-none text-center shadow-inner" value={editModal.data.progress} onChange={e => setEditModal({...editModal, data: {...editModal.data, progress: e.target.value}})} />
                         </div>
                       </div>
                     </>
                   )}
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Tenggat Waktu</label>
                      <input type="date" required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none cursor-pointer" value={editModal.data.deadline} onChange={e => setEditModal({...editModal, data: {...editModal.data, deadline: e.target.value}})} />
                   </div>
                   <div className="pt-2"><button type="submit" disabled={isSyncing} className="w-full bg-status-selesai text-white font-bold py-3 rounded-xl shadow-md active:scale-95 transition-all text-sm outline-none flex justify-center items-center gap-2 cursor-pointer">{isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</> : <><i className="fa-solid fa-floppy-disk"></i> Simpan Perubahan</>}</button></div>
                </form>
             </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL EDIT VOTING & IURAN ==================== */}
      {editVoteModal.isOpen && (
        <div className="fixed inset-0 z-[9999] bg-midnight/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-slide-up max-h-[90vh] overflow-y-auto">
             <div className="bg-gradient-to-r from-midnight to-midnight-light p-4 px-5 flex justify-between items-center text-white">
                <h3 className="font-black text-sm uppercase tracking-wider"><i className="fa-solid fa-pen-to-square mr-2 text-status-selesai"></i> Edit Kotak Suara & Iuran</h3>
                <button type="button" onClick={() => setEditVoteModal({isOpen: false, id:null, title:'', description:'', deadline:'', options:[''], isMulti:false, allowMultipleSubmissions:false, allowUpdate:true, enableNominal:false})} className="opacity-70 hover:opacity-100 outline-none cursor-pointer"><i className="fa-solid fa-xmark text-xl"></i></button>
             </div>
             <div className="p-6">
                <form onSubmit={handleSaveEditVote} className="space-y-4">
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Topik / Nama Voting / Iuran</label>
                      <input required type="text" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editVoteModal.title} onChange={e => setEditVoteModal({...editVoteModal, title: e.target.value})} />
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Deskripsi / Keterangan</label>
                      <input type="text" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editVoteModal.description || ''} onChange={e => setEditVoteModal({...editVoteModal, description: e.target.value})} placeholder="Opsional..." />
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Batas Waktu Vote (Deadline)</label>
                      <input type="date" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none cursor-pointer" value={editVoteModal.deadline || ''} onChange={e => setEditVoteModal({...editVoteModal, deadline: e.target.value})} />
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">
                        Opsi Pilihan {editVoteModal.enableNominal ? '(Minimal 1 Kategori)' : '(Minimal 2 Opsi)'}
                      </label>
                      {(editVoteModal.options || []).map((opt, idx) => (
                        <div key={idx} className="flex gap-2 mb-2">
                          <input required type="text" className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-midnight outline-none" value={opt} onChange={e => { const newArr = [...editVoteModal.options]; newArr[idx] = e.target.value; setEditVoteModal({...editVoteModal, options: newArr}); }} />
                          {(editVoteModal.options?.length || 0) > 1 && (<button type="button" onClick={() => setEditVoteModal({...editVoteModal, options: editVoteModal.options.filter((_, i) => i !== idx)})} className="bg-red-50 text-red-500 border border-red-200 w-10 rounded-xl flex items-center justify-center outline-none cursor-pointer"><i className="fa-solid fa-trash text-xs"></i></button>)}
                        </div>
                      ))}
                      <button type="button" onClick={() => setEditVoteModal({...editVoteModal, options: [...(editVoteModal.options || []), '']})} className="text-xs font-bold text-status-selesai mt-1 outline-none cursor-pointer"><i className="fa-solid fa-plus mr-1"></i> Tambah Opsi</button>
                   </div>
                   <div className="space-y-2 pt-1">
                     <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                        <input type="checkbox" id="editMultiVote" checked={editVoteModal.isMulti} onChange={e => setEditVoteModal({...editVoteModal, isMulti: e.target.checked})} className="w-4 h-4 accent-blue-500 rounded outline-none cursor-pointer" />
                        <label htmlFor="editMultiVote" className="text-xs font-bold text-midnight cursor-pointer select-none">Multi Vote (Bisa Pilih &gt; 1)</label>
                     </div>
                     <div className="flex items-center gap-3 bg-emerald-50 p-3 rounded-xl border border-emerald-200">
                        <input type="checkbox" id="editEnableNominal" checked={editVoteModal.enableNominal} onChange={e => setEditVoteModal({...editVoteModal, enableNominal: e.target.checked})} className="w-4 h-4 accent-emerald-600 rounded outline-none cursor-pointer" />
                        <label htmlFor="editEnableNominal" className="text-xs font-bold text-emerald-900 cursor-pointer select-none">Mode Sumbangan / Iuran (Input Nominal Rp)</label>
                     </div>
                     <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                        <input type="checkbox" id="editAllowMultiple" checked={editVoteModal.allowMultipleSubmissions} onChange={e => setEditVoteModal({...editVoteModal, allowMultipleSubmissions: e.target.checked})} className="w-4 h-4 accent-blue-500 rounded outline-none cursor-pointer" />
                        <label htmlFor="editAllowMultiple" className="text-xs font-bold text-midnight cursor-pointer select-none">Mode Akumulasi (Bisa Input Berulang)</label>
                     </div>
                     <div className={`flex items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 ${editVoteModal.allowMultipleSubmissions ? 'opacity-40' : ''}`}>
                        <input type="checkbox" id="editAllowUpdate" checked={editVoteModal.allowUpdate} disabled={editVoteModal.allowMultipleSubmissions} onChange={e => setEditVoteModal({...editVoteModal, allowUpdate: e.target.checked})} className="w-4 h-4 accent-amber-500 rounded outline-none cursor-pointer" />
                        <label htmlFor="editAllowUpdate" className="text-xs font-bold text-midnight cursor-pointer select-none">Bisa Edit / Perbarui Pilihan</label>
                     </div>
                   </div>
                   <div className="pt-2"><button type="submit" disabled={isSyncing} className="w-full bg-status-selesai text-white font-bold py-3 rounded-xl shadow-md active:scale-95 transition-all text-sm outline-none flex justify-center items-center gap-2 cursor-pointer">{isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</> : <><i className="fa-solid fa-floppy-disk"></i> Simpan Perubahan</>}</button></div>
                </form>
             </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL EDIT PEJABAT TTD ==================== */}
      {editSigModal.isOpen && (
        <div className="fixed inset-0 z-[9999] bg-midnight/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-slide-up">
             <div className="bg-gradient-to-r from-midnight to-midnight-light p-4 px-5 flex justify-between items-center text-white">
                <h3 className="font-black text-sm uppercase tracking-wider"><i className="fa-solid fa-pen-to-square mr-2 text-status-selesai"></i> Edit Pejabat</h3>
                <button type="button" onClick={() => setEditSigModal({isOpen: false, id:null, jabatan:'', nama:'', nip:''})} className="opacity-70 hover:opacity-100 outline-none cursor-pointer"><i className="fa-solid fa-xmark text-xl"></i></button>
             </div>
             <div className="p-6">
                <form onSubmit={handleEditSignature} className="space-y-4">
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Jabatan</label>
                      <input required type="text" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editSigModal.jabatan} onChange={e => setEditSigModal({...editSigModal, jabatan: e.target.value})} />
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Nama Pejabat</label>
                      <input required type="text" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editSigModal.nama} onChange={e => setEditSigModal({...editSigModal, nama: e.target.value})} />
                   </div>
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">NIP</label>
                      <input required type="text" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editSigModal.nip} onChange={e => setEditSigModal({...editSigModal, nip: e.target.value})} />
                   </div>
                   <div className="pt-2"><button type="submit" disabled={isSyncing} className="w-full bg-status-selesai text-white font-bold py-3 rounded-xl shadow-md active:scale-95 transition-all text-sm outline-none flex justify-center items-center gap-2 cursor-pointer">{isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</> : <><i className="fa-solid fa-floppy-disk"></i> Simpan Perubahan</>}</button></div>
                </form>
             </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL EDIT EVENT ABSENSI ==================== */}
      {editAbsEventModal.isOpen && (
        <div className="fixed inset-0 z-[9999] bg-midnight/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-slide-up">
             <div className="bg-gradient-to-r from-midnight to-midnight-light p-4 px-5 flex justify-between items-center text-white">
                <h3 className="font-black text-sm uppercase tracking-wider"><i className="fa-solid fa-pen-to-square mr-2 text-status-selesai"></i> Edit Kegiatan Absen</h3>
                <button type="button" onClick={() => setEditAbsEventModal({isOpen: false, id:null, title:'', date:'', timeLimit:'', location:'', minRows:29})} className="opacity-70 hover:opacity-100 outline-none cursor-pointer"><i className="fa-solid fa-xmark text-xl"></i></button>
             </div>
             <div className="p-6">
                <form onSubmit={handleEditAttendanceEvent} className="space-y-4">
                   <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Topik Kegiatan</label>
                      <input required type="text" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editAbsEventModal.title} onChange={e => setEditAbsEventModal({...editAbsEventModal, title: e.target.value})} />
                   </div>
                   <div className="grid grid-cols-2 gap-3">
                     <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Tanggal Pelaksanaan</label>
                        <input required type="date" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none cursor-pointer" value={editAbsEventModal.date} onChange={e => setEditAbsEventModal({...editAbsEventModal, date: e.target.value})} />
                     </div>
                     <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Batas Waktu Absen (Jam)</label>
                        <input required type="time" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none cursor-pointer" value={editAbsEventModal.timeLimit} onChange={e => setEditAbsEventModal({...editAbsEventModal, timeLimit: e.target.value})} />
                     </div>
                   </div>
                   <div className="grid grid-cols-3 gap-3">
                     <div className="col-span-2">
                        <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Tempat / Lokasi</label>
                        <input required type="text" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none" value={editAbsEventModal.location} onChange={e => setEditAbsEventModal({...editAbsEventModal, location: e.target.value})} />
                     </div>
                     <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Target Min. Baris</label>
                        <input required type="number" min="1" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold text-midnight outline-none text-center shadow-inner" value={editAbsEventModal.minRows} onChange={e => setEditAbsEventModal({...editAbsEventModal, minRows: e.target.value})} />
                     </div>
                   </div>
                   <div className="pt-2">
                     <button type="submit" disabled={isSyncing} className="w-full bg-status-selesai text-white font-bold py-3 rounded-xl shadow-md active:scale-95 transition-all text-sm outline-none flex justify-center items-center gap-2 cursor-pointer">
                       {isSyncing ? <><i className="fa-solid fa-circle-notch fa-spin"></i> Menyimpan...</> : <><i className="fa-solid fa-floppy-disk"></i> Simpan Perubahan</>}
                     </button>
                   </div>
                </form>
             </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminMenu;
