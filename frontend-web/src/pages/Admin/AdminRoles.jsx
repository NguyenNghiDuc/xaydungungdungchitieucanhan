import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminRoles.css';

const roleGuidance = [
  { key: 'user', title: 'Người dùng', access: ['Chỉ truy cập dữ liệu tài chính thuộc tài khoản của mình.', 'Quản lý ví, giao dịch, ngân sách, mục tiêu và khoản nợ cá nhân.'] },
  { key: 'support', title: 'Hỗ trợ', access: ['Đọc và xử lý yêu cầu hỗ trợ. Không xem dữ liệu ví của người khác.'] },
  { key: 'operator', title: 'Admin vận hành', access: ['Có quyền hỗ trợ và xem thống kê tổng hợp.', 'Không xuất giao dịch chi tiết hoặc sửa quyền.'] },
  { key: 'admin', title: 'Super Admin', access: ['Truy cập khu vực quản trị và dữ liệu tổng hợp.', 'Quản lý tài khoản, cấu hình hệ thống, nhật ký và giám sát.'] }
];

export default function AdminRoles() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const mounted = useRef(false);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/admin/roles');
      if (mounted.current && id === requestId.current) setData(response.data);
    } catch (err) {
      if (mounted.current && id === requestId.current) setError(err.response?.data?.message || 'Không thể tải thông tin vai trò và quyền.');
    } finally {
      if (mounted.current && id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
      requestId.current += 1;
    };
  }, [load]);

  return <section className="admin-page admin-page-roles">
    <header className="admin-page-head">
      <div><small>SAFESPEND / ADMIN</small><h1>Vai trò & quyền</h1><p>Tổng quan mô hình phân quyền đang được backend áp dụng.</p></div>
      <button type="button" onClick={load} disabled={loading}>{loading ? 'Đang tải…' : 'Làm mới'}</button>
    </header>
    {error && <div className="admin-error" role="alert"><span>{error}</span><button type="button" onClick={load} disabled={loading}>Thử lại</button></div>}
    {!data && loading && <article className="admin-panel" role="status">Đang tải cấu hình vai trò…</article>}
    {data && <>
      <div className="admin-role-summary">
        {data.roles.map(role => <article className="admin-panel admin-role-card" key={role.key}>
          <div className="admin-role-card-head"><h2>{role.label}</h2><span className={'admin-role-key is-' + role.key}>{role.key}</span></div>
          <strong className="admin-role-count">{role.count.toLocaleString('vi-VN')}</strong>
          <p>{role.description}</p>
        </article>)}
      </div>
      <section className="admin-panel admin-role-active">
        <div><h2>Super Admin đang hoạt động</h2><p>Tài khoản admin có trạng thái active và có thể sử dụng khu vực quản trị.</p></div>
        <strong>{data.activeAdmins.toLocaleString('vi-VN')}</strong>
      </section>
      <h2>Phạm vi quyền hiện tại</h2>
      <div className="admin-role-summary">
        {roleGuidance.map(role => <article className="admin-panel admin-role-detail" key={role.key}>
          <h3>{role.title}</h3><ul>{role.access.map(item => <li key={item}>{item}</li>)}</ul>
        </article>)}
      </div>
      <article className="admin-notice admin-role-limits">
        <strong>Giới hạn mô hình phân quyền</strong>
        <p>Hệ thống hiện hỗ trợ 4 vai trò cố định. Chưa hỗ trợ tạo vai trò tùy chỉnh hoặc cấp quyền riêng theo từng module.</p>
        <p>Thay đổi vai trò được thực hiện tại mục Người dùng và được ghi vào Audit Logs. Backend kiểm tra quyền ở mỗi request; không chỉ ẩn/hiện menu trên giao diện.</p>
        {data.customRolesSupported === false && <small>Trạng thái backend: chưa hỗ trợ vai trò tùy chỉnh.</small>}
      </article>
    </>}
  </section>;
}
