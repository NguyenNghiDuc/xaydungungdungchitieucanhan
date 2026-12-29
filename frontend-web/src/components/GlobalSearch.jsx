import {useEffect,useMemo,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {Search,ArrowUpRight} from 'lucide-react';
import {api} from '../services/api';
import {useSite} from '../contexts/Site';
import {Dialog} from './TransactionEditor';

import {normalizeSearch} from '../utils/search';
export default function GlobalSearch({pages,compact=false}){
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[rows,setRows]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState('');
  const {enabled}=useSite();const navigate=useNavigate();
  useEffect(()=>{
    if(compact)return;
    const listener=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setOpen(v=>!v);}};
    window.addEventListener('keydown',listener);return()=>window.removeEventListener('keydown',listener);
  },[compact]);
  const allowed=useMemo(()=>pages.filter(p=>enabled(p.path)),[pages,enabled]);
  const matches=allowed.filter(p=>normalizeSearch(p.title).includes(normalizeSearch(query))).slice(0,12);
  useEffect(()=>{
    setRows([]);setError('');setLoading(false);
    const q=query.trim();
    if(!open||q.length<2)return;
    setLoading(true);
    const ctl=new AbortController();
    const timer=setTimeout(async()=>{
      try{const {data}=await api.get('/search',{params:{q},signal:ctl.signal});if(!ctl.signal.aborted)setRows(Array.isArray(data)?data:[]);}
      catch(err){if(!ctl.signal.aborted)setError(err.response?.data?.message||'Không thể tìm dữ liệu.');}
      finally{if(!ctl.signal.aborted)setLoading(false);}
    },250);
    return()=>{clearTimeout(timer);ctl.abort();};
  },[query,open]);
  const close=()=>{setOpen(false);setQuery('');};
  const choose=path=>{close();navigate(path);};
  return <>
    <button type="button" className={compact?'grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-700':'btn-secondary w-full justify-start'} aria-label="Tìm kiếm toàn website" onClick={()=>setOpen(true)}><Search size={18}/>{!compact&&<><span className="flex-1 text-left">Tìm kiếm</span><kbd className="text-xs text-slate-500">Ctrl K</kbd></>}</button>
    {open&&<Dialog title="Tìm kiếm toàn website" onClose={close}>
      <label className="relative block"><Search className="absolute left-3 top-3 text-slate-400" size={18}/><input autoFocus aria-label="Tìm tính năng hoặc dữ liệu" className="input pl-10" maxLength={80} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Tìm ví, giao dịch, chức năng..."/></label>
      <div className="space-y-4 mt-4 max-h-[55vh] overflow-y-auto">
        {!!matches.length&&<section className="space-y-1"><h3 className="text-xs font-semibold text-slate-500">Chức năng</h3>{matches.map(p=><button type="button" key={p.path} className="flex w-full items-center gap-2 rounded-xl p-2.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800" onClick={()=>choose(p.path)}><span className="flex-1 min-w-0 break-words">{p.title}</span><ArrowUpRight size={16}/></button>)}</section>}
        {query.trim().length>=2&&<section className="space-y-1"><h3 className="text-xs font-semibold text-slate-500">Dữ liệu của bạn</h3>{loading&&<p role="status" className="text-sm text-slate-500">Đang tìm…</p>}{error&&<p role="alert" className="text-sm text-rose-600">{error}</p>}
          {rows.filter(item=>typeof item?.path==='string'&&item.path.startsWith('/')&&!item.path.startsWith('//')&&enabled(item.path.split('?')[0])).map(item=><button key={item.path+item.id} type="button" className="flex w-full items-center gap-2 rounded-xl p-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800" onClick={()=>choose(item.path)}><div className="flex-1 min-w-0"><p className="font-semibold text-sm break-words">{item.title}</p><p className="text-xs text-slate-500">{allowed.find(p=>p.path===item.path.split('?')[0])?.title||'Mở chức năng'}</p></div><ArrowUpRight size={16}/></button>)}
          {!loading&&!error&&!rows.length&&<p className="text-sm text-slate-500">Không tìm thấy dữ liệu phù hợp.</p>}
        </section>}
      </div>
    </Dialog>}
  </>;
}
