import {useState} from 'react';
import {Link} from 'react-router-dom';
import {CheckCircle2,Circle,ArrowRight,BookOpen} from 'lucide-react';
import {api} from '../services/api';
import {useSite} from '../contexts/Site';
import {useFinanceResource,financeError} from '../services/useFinanceResource';
import {Feedback} from './FinancePartFourUI';

const steps=[
  ['wallet','Tạo hoặc kiểm tra ví chính','/wallets','Đặt tên ví và cập nhật số dư.'],
  ['transaction','Ghi giao dịch đầu tiên','/transactions','Ghi thu nhập hoặc khoản chi.'],
  ['budget','Đặt ngân sách','/budgets','Chọn danh mục và giới hạn chi tiêu.'],
  ['goal','Tạo mục tiêu tiết kiệm','/goals','Lên kế hoạch cho mục tiêu của bạn.'],
  ['security','Bảo mật tài khoản','/settings','Bật xác thực hai bước hoặc Passkey.']
];
export default function Onboarding({settings=false}){
  const status=useFinanceResource('/onboarding'),{enabled}=useSite();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const value=status.value;
  const allowed=steps.filter(([, ,path])=>enabled(path));
  const completed=allowed.filter(([key])=>value?.steps?.[key]).length;
  async function toggle(dismissed){
    setBusy(true);setError('');
    try{await api.put('/onboarding',{dismissed});status.setValue(current=>({...current,dismissed}));}
    catch(err){setError(financeError(err));}finally{setBusy(false);}
  }
  if(!settings&&(!value?.steps||value.dismissed||completed===allowed.length))return null;
  if(settings)return <section className="card mt-5 space-y-3"><h2 className="font-bold flex items-center gap-2"><BookOpen size={18}/>Hướng dẫn bắt đầu</h2><p className="text-sm text-slate-500">Mở checklist thiết lập tài khoản và các thao tác cơ bản từ Tổng quan.</p><Feedback error={error}/>
    {value?.dismissed?<button className="btn-secondary" disabled={busy} onClick={()=>toggle(false)}>Hiện lại hướng dẫn</button>:<Link className="btn-secondary" to="/dashboard#onboarding">Xem tổng quan</Link>}
  </section>;
  return <section className="card space-y-4" id="onboarding">
    <div className="finance-section-head"><div><h2 className="font-bold flex items-center gap-2"><BookOpen size={19}/>Bắt đầu với SafeSpend</h2><p className="mt-1 text-xs text-slate-500">Hoàn thành {completed}/{allowed.length} bước thiết lập.</p></div><button className="btn-secondary" disabled={busy} onClick={()=>toggle(true)}>Ẩn hướng dẫn</button></div>
    <progress className="finance-progress" aria-label="Tiến độ hướng dẫn" max={allowed.length||1} value={completed}/>
    <div className="grid gap-2 sm:grid-cols-2">{allowed.map(([key,title,path,description])=><Link key={key} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 min-w-0 hover:border-emerald-500 dark:border-slate-700" to={path}>
      {value.steps[key]?<CheckCircle2 className="text-emerald-600 shrink-0" size={20}/>:<Circle className="text-slate-400 shrink-0" size={20}/>}
      <div className="min-w-0 flex-1"><p className="font-semibold text-sm break-words">{title}</p><p className="text-xs text-slate-500 break-words">{description}</p></div><ArrowRight size={16} className="shrink-0"/>
    </Link>)}</div><Feedback error={error}/>
  </section>;
}
