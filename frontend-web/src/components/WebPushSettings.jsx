import {useEffect,useState,useRef} from 'react';
import {BellRing} from 'lucide-react';
import {api} from '../services/api';
import {useFinanceResource,financeError} from '../services/useFinanceResource';
import {Feedback,ResourceState} from './FinancePartFourUI';
const supported=()=>window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const decode=key=>Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(key.length/4)*4,'=')),char=>char.charCodeAt(0));
export default function WebPushSettings(){
  const config=useFinanceResource('/web-push/config'),[local,setLocal]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const lock=useRef(false);
  useEffect(()=>{if(supported())navigator.serviceWorker.getRegistration('/').then(reg=>reg?.pushManager.getSubscription()).then(s=>setLocal(!!s)).catch(()=>{});},[]);
  async function change(enable){
    if(lock.current)return;lock.current=true;setBusy(true);setMessage('');setError('');
    let created=null;
    try{
      if(!supported())throw Error('Trình duyệt hoặc địa chỉ web không hỗ trợ Web Push.');
      if(enable){
        if(!config.value?.enabled)throw Error('Máy chủ chưa cấu hình Web Push.');
        const permission=await Notification.requestPermission();
        if(permission!=='granted')throw Error('Bạn chưa cấp quyền thông báo. Kiểm tra cài đặt trình duyệt.');
      }
      const reg=await navigator.serviceWorker.getRegistration('/');
      if(!reg?.active)throw Error('Cần bản web production và service worker đang hoạt động. Trên iPhone hãy thêm web vào màn hình chính.');
      let sub=await reg.pushManager.getSubscription();
      if(enable){
        if(!sub){sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decode(config.value.publicKey)});created=sub;}
        const {endpoint,keys}=sub.toJSON();
        await api.post('/web-push/subscriptions',{endpoint,keys});
        setLocal(true);setMessage('Đã bật thông báo nền trên trình duyệt này.');
      }else{
        if(sub){await api.delete('/web-push/subscriptions',{data:{endpoint:sub.endpoint}});await sub.unsubscribe();}
        setLocal(false);setMessage('Đã tắt thông báo nền.');
      }
      config.refresh();
    }catch(err){if(created)await created.unsubscribe().catch(()=>{});setError(err.response?.data?.message||err.message||financeError(err));}
    finally{lock.current=false;setBusy(false);}
  }
  const active=local&&config.value?.registered;
  return <section className="card mt-5 space-y-3"><div className="finance-section-head"><h2 className="font-bold flex items-center gap-2"><BellRing size={19}/>Thông báo khi đóng website</h2><span className="finance-badge">{active?'Đang bật':'Đang tắt'}</span></div>
    <p className="text-sm text-slate-500">Nhận thông báo mới kể cả khi đã đóng tab. Thông báo hệ điều hành chỉ nhắc mở SafeSpend, không hiển thị số tiền hoặc thông tin riêng tư.</p>
    <ResourceState resource={config}/><Feedback error={error} message={message}/>
    {!supported()&&<p className="finance-hint">Cần HTTPS và trình duyệt hỗ trợ Web Push. Trên iPhone/iPad, cài web ở màn hình chính trước.</p>}
    {config.value&&!config.value.enabled&&<p className="finance-hint">Máy chủ chưa cấu hình cặp khóa VAPID.</p>}
    <div className="finance-actions"><button className="btn-primary" disabled={busy||!supported()||!config.value?.enabled||active} onClick={()=>change(true)}>Bật thông báo nền</button><button className="btn-secondary" disabled={busy||!local} onClick={()=>change(false)}>Tắt thông báo nền</button></div>
  </section>;
}
