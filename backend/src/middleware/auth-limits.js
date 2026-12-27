import { rateLimit } from 'express-rate-limit';

function limitRequests(limit, minutes, message) {
  return rateLimit({
    windowMs: minutes * 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message }, skip: () => process.env.NODE_ENV === 'test'
  });
}

export const loginLimit = limitRequests(15, 15, 'Bạn đã thử đăng nhập nhiều lần. Vui lòng thử lại sau 15 phút.');
export const sendLimit = limitRequests(5, 10, 'Bạn đã yêu cầu nhiều mã. Vui lòng thử lại sau 10 phút.');
export const verifyLimit = limitRequests(20, 10, 'Bạn đã thử xác minh nhiều lần. Vui lòng thử lại sau 10 phút.');
