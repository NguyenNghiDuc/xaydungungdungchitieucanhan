import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import TransferForm from '../components/TransferForm';
import TransferHistory from '../components/TransferHistory';
import BankTransferForm from '../components/BankTransferForm';
import { useWalletTransfers } from '../services/useWalletTransfers';
import '../styles/Transfers.css';

export default function Transfers() {
  const data = useWalletTransfers();
  const [message, setMessage] = useState('');
  const [params, setParams] = useSearchParams();
  const bank = params.get('mode') === 'bank';
  return <div className="page-transfers">
    <Link to="/wallets" className="btn-secondary mb-4"><ArrowLeft size={17}/>Quay lại ví tiền</Link>
    <h1 className="text-2xl font-bold">Chuyển tiền</h1>
    <nav aria-label="Loại chuyển tiền" className="transfer-tabs">
      <button type="button" aria-pressed={!bank} onClick={() => setParams({})}>Giữa các ví</button>
      <button type="button" aria-pressed={bank} onClick={() => setParams({mode:'bank'})}>Liên ngân hàng</button>
    </nav>
    {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <section className="card mt-5" hidden={bank}>
      <h2 className="font-bold mb-4">Chuyển tiền giữa các ví</h2>
      <TransferForm wallets={data.wallets} loading={data.walletLoading} loadError={data.walletError} onRetry={data.loadWallets}
        onSuccess={async () => { setMessage('Đã chuyển tiền giữa hai ví.'); await data.refreshAfterTransfer(); }}/>
    </section>
    {/* Keep pending bank requests mounted if the user switches tabs. */}
    <section hidden={!bank}><BankTransferForm data={data}/></section>
    <TransferHistory data={data} onReversed={async () => { setMessage('Đã hoàn tác giao dịch chuyển tiền.'); await data.refresh(); }}/>
  </div>;
}
