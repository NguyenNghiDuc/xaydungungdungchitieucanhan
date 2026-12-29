import {useEffect,useRef,useState} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {KeyRound,ShieldCheck,Download,Fingerprint,AlertTriangle,Copy} from 'lucide-react';
import {startRegistration,browserSupportsWebAuthn} from '@simplewebauthn/browser';
import {api} from '../services/api';
import {useAuth} from '../contexts/AuthContext';
import {useFinanceResource,financeError} from '../services/useFinanceResource';
import {Dialog} from './TransactionEditor';
import {Field,Feedback,ResourceState} from './FinancePartFourUI';

const actions={'totp-enroll':'Thiết lập Google Authenticator','totp-disable':'Tắt Authenticator','totp-recovery':'Tạo lại mã khôi phục','passkey-add':'Thêm passkey','passkey-remove':'Xóa passkey','export':'Tải bản sao dữ liệu cá nhân'};
function downloadJson(data){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='safespend-personal-data.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function SensitiveAction({action,row,method,onClose,onDone}){
  const [emailCode,setEmailCode]=useState(''),[factorCode,setFactorCode]=useState(''),[name,setName]=useState('Thiết bị của tôi');
  const [sent,setSent]=useState(false),[setup,setSetup]=useState(null),[code,setCode]=useState(''),[recovery,setRecovery]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const lock=useRef(false), [nextSend,setNextSend]=useState(0);
  useEffect(()=>{if(!nextSend)return;const timer=setTimeout(()=>setNextSend(0),Math.max(0,nextSend-Date.now()));return()=>clearTimeout(timer);},[nextSend]);
  async function run(fn){
    if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');
    try{await fn();}catch(err){setError(err.response?.data?.message||(err.name==='NotAllowedError'?'Bạn đã hủy hoặc thiết bị không hỗ trợ xác thực. Yêu cầu mã email mới để thử lại.':err.message||financeError(err)));}
    finally{lock.current=false;setBusy(false);}
  }
  const request=()=>run(async()=>{await api.post('/auth/security/step-up/request',{action});setSent(true);setNextSend(Date.now()+60000);setEmailCode('');setNotice('Mã xác nhận đã được gửi qua email.');});
  async function confirm(e){
    e.preventDefault();
    await run(async()=>{
      const step={emailCode,...(method?.totpEnabled?{factorCode:factorCode.trim()}: {})};
      if(action==='totp-enroll'){
        const {data}=await api.post('/auth/security/totp/setup',step);setSetup(data);setEmailCode('');setFactorCode('');
      }else if(action==='totp-recovery'){
        const {data}=await api.post('/auth/security/totp/recovery',step);setRecovery(data.recoveryCodes);onDone(null,undefined,true);
      }else if(action==='totp-disable'){
        await api.post('/auth/security/totp/disable',step);onDone('Đã tắt Authenticator.',{totpEnabled:false});
      }else if(action==='passkey-add'){
        const {data}=await api.post('/auth/security/passkeys/options',{...step,name});
        const response=await startRegistration({optionsJSON:data.options});
        await api.post('/auth/security/passkeys/verify',{id:data.id,name,response});onDone('Đã thêm passkey.');
      }else if(action==='passkey-remove'){
        await api.delete('/auth/security/passkeys/'+row.id,{data:step});onDone('Đã xóa passkey.');
      }else{
        const {data}=await api.post('/personal-data/export',step,{timeout:60000});downloadJson(data);onDone('Đã tải bản sao dữ liệu.');
      }
    });
  }
  const enable=e=>{e.preventDefault();run(async()=>{
    const {data}=await api.post('/auth/security/totp/enable',{code});setSetup(null);setCode('');setRecovery(data.recoveryCodes);onDone(null,{totpEnabled:true},true);
  });};
  return <Dialog title={actions[action]} busy={busy} onClose={onClose}>
    <Feedback error={error} message={notice}/>
    {recovery?<div className="space-y-4">
      <p className="finance-hint"><AlertTriangle size={18}/>Lưu các mã này ở nơi an toàn. Mỗi mã chỉ dùng một lần khi mất thiết bị. SafeSpend không hiển thị lại mã.</p>
      <div className="grid gap-2 sm:grid-cols-2">{recovery.map(c=><code key={c} className="rounded-lg bg-slate-100 p-2 text-center font-mono text-sm break-all dark:bg-slate-800">{c}</code>)}</div>
      <button className="btn-secondary" type="button" onClick={()=>navigator.clipboard.writeText(recovery.join('\n')).then(()=>setNotice('Đã sao chép mã khôi phục.')).catch(()=>setError('Hãy sao chép thủ công.'))}><Copy size={16}/>Sao chép mã</button>
      <button className="btn-primary w-full" type="button" onClick={onClose}>Tôi đã lưu mã khôi phục</button>
    </div>:setup?<form className="space-y-4" onSubmit={enable}>
      <p className="text-sm">Mở Google Authenticator hoặc ứng dụng TOTP tương thích, quét QR bên dưới. Với cùng một điện thoại, nhập khóa thủ công.</p>
      <div className="mx-auto w-fit max-w-full rounded-xl bg-white p-3"><QRCodeSVG value={setup.uri} size={184}/></div>
      <div className="rounded-xl border border-slate-200 p-3 break-all text-center font-mono select-all">{setup.secret}</div>
      <Field label="Mã 6 số trong ứng dụng"><input className="input" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" autoComplete="one-time-code" required value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/></Field>
      <p className="text-xs text-slate-500">Thiết lập hết hạn sau 10 phút. Không chia sẻ QR hoặc khóa bí mật.</p>
      <button className="btn-primary w-full" disabled={busy||code.length!==6}>Xác nhận và bật</button>
    </form>:<form className="space-y-4" onSubmit={confirm}>
      <p className="text-sm text-slate-500">Xác minh email để bảo vệ thao tác nhạy cảm.{method?.totpEnabled?' Nhập thêm mã Authenticator hoặc mã khôi phục.':''}</p>
      {action==='passkey-add'&&<Field label="Tên thiết bị"><input className="input" value={name} onChange={e=>setName(e.target.value)} required maxLength={80}/></Field>}
      {action==='passkey-remove'&&<p className="text-sm break-words">Xóa passkey: <strong>{row.name}</strong></p>}
      {action==='export'&&<p className="finance-hint">Tệp JSON chứa dữ liệu tài chính và hồ sơ cá nhân chưa mã hóa. Không chứa mật khẩu, token, khóa xác thực hoặc ảnh hóa đơn gốc. Hãy lưu riêng tư.</p>}
      <button className="btn-secondary" type="button" disabled={busy||!!nextSend} onClick={request}>{nextSend?'Đã gửi mã · chờ 60 giây':sent?'Gửi lại mã email':'Gửi mã xác nhận qua email'}</button>
      {sent&&<><Field label="Mã email 6 số"><input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={emailCode} onChange={e=>setEmailCode(e.target.value.replace(/\D/g,''))} required/></Field>
        {method?.totpEnabled&&<Field label="Mã Authenticator hoặc mã khôi phục"><input className="input" value={factorCode} maxLength={16} autoComplete="one-time-code" onChange={e=>setFactorCode(e.target.value.replace(/[^a-fA-F0-9]/g,''))} required pattern="([0-9]{6}|[a-fA-F0-9]{16})"/></Field>}
        <button className="btn-primary w-full" disabled={busy||emailCode.length!==6}>{busy?'Đang xử lý…':'Xác nhận và tiếp tục'}</button></>}
    </form>}
  </Dialog>;
}
export default function SecurityExperience(){
  const {updateUser}=useAuth();
  const methods=useFinanceResource('/auth/security/methods');
  const [action,setAction]=useState(null),[message,setMessage]=useState('');
  const data=methods.value;
  const close=()=>setAction(null);
  const done=(msg,patch,keepOpen=false)=>{if(patch)updateUser(patch);if(msg)setMessage(msg);if(!keepOpen)close();methods.refresh();};
  return <div className="space-y-5 mt-5" id="advanced-security">
    <section className="card space-y-4">
      <div className="finance-section-head"><div><h2 className="font-bold flex items-center gap-2"><ShieldCheck size={19}/>Google Authenticator</h2><p className="text-xs text-slate-500 mt-1">Mã 6 số thay đổi mỗi 30 giây, không cần nhận email khi đăng nhập.</p></div>{data&&<span className={'finance-badge '+(data.totpEnabled?'finance-positive':'')}>{data.totpEnabled?'Đang bật':'Đang tắt'}</span>}</div>
      <ResourceState resource={methods}/>
      {data&&!data.totpConfigured&&<p className="finance-hint">Máy chủ cần cấu hình khóa mã hóa Authenticator để sử dụng.</p>}
      {data?.totpEnabled&&<p className="text-sm">Còn {data.remainingRecoveryCodes} mã khôi phục. Authenticator được ưu tiên khi cả hai phương thức 2FA đều bật.</p>}
      <div className="finance-actions"><button className="btn-secondary" disabled={!data?.totpConfigured||methods.loading} onClick={()=>setAction({type:data.totpEnabled?'totp-disable':'totp-enroll'})}>{data?.totpEnabled?'Tắt Authenticator':'Thiết lập Authenticator'}</button>{data?.totpEnabled&&<button className="btn-secondary" disabled={!data.totpConfigured||methods.loading} onClick={()=>setAction({type:'totp-recovery'})}>Tạo lại mã khôi phục</button>}</div>
    </section>
    <section className="card space-y-4">
      <h2 className="font-bold flex items-center gap-2"><Fingerprint size={19}/>Passkey / Face ID</h2>
      <p className="text-sm text-slate-500">Đăng nhập bằng Face ID, vân tay, mã PIN hoặc khóa bảo mật do thiết bị hỗ trợ. Không lưu dữ liệu sinh trắc học trên SafeSpend.</p>
      {data&&!data.passkeyConfigured&&<p className="finance-hint">Cần tên miền HTTPS và cấu hình WebAuthn trên API. Passkey không hoạt động trên mọi địa chỉ Codespaces.</p>}
      {data?.passkeys?.map(row=><div className="finance-record finance-section-head" key={row.id}><div className="min-w-0"><p className="font-semibold break-words">{row.name}</p><p className="text-xs text-slate-500">Đã tạo {new Date(row.createdAt).toLocaleDateString('vi-VN')}{row.lastUsedAt?' · Lần dùng '+new Date(row.lastUsedAt).toLocaleDateString('vi-VN'):''}</p></div><button className="btn-secondary" onClick={()=>setAction({type:'passkey-remove',row})}>Xóa</button></div>)}
      <button className="btn-primary" disabled={!data?.passkeyConfigured||!browserSupportsWebAuthn()||methods.loading} onClick={()=>setAction({type:'passkey-add'})}><KeyRound size={16}/>Thêm passkey</button>
    </section>
    <section className="card space-y-3">
      <h2 className="font-bold flex items-center gap-2"><Download size={19}/>Sao lưu dữ liệu cá nhân</h2>
      <p className="text-sm text-slate-500">Xuất bản sao JSON của dữ liệu thuộc tài khoản, gồm lịch sử giao dịch, ví, báo cáo, cài đặt và kế hoạch. Tệp dùng để lưu trữ, chưa hỗ trợ khôi phục tự động.</p>
      <button className="btn-secondary" disabled={!data||methods.loading} onClick={()=>setAction({type:'export'})}>Tải dữ liệu của tôi</button>
    </section>
    {message&&<Feedback message={message}/>}
    {action&&<SensitiveAction key={action.type+':'+(action.row?.id||'')} action={action.type} row={action.row} method={data} onClose={close} onDone={done}/>}
  </div>;
}
