import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { createOtp, consumeOtp } from './otp.service.js';
import { consumeAccountFactor, factorCodeSchema } from './authenticator.js';
import { fail } from './site.js';

export const sensitiveActions=['totp-enroll','totp-disable','totp-recovery','passkey-add','passkey-remove','export'];
export const stepFields={emailCode:z.string().regex(/^\d{6}$/),factorCode:factorCodeSchema.optional()};
const purpose=(req,action)=>'sensitive:'+req.sessionId+':'+action;
export async function requestStep(req,action) {
  const user=await prisma.user.findUnique({where:{id:req.userId}});
  if(!user)fail(401,'Phiên đăng nhập không hợp lệ.');
  await createOtp(user,'securityStepCode','Xác nhận thao tác bảo mật SafeSpend',purpose(req,action));
}
export async function authorizeStep(req,action,{emailCode,factorCode}) {
  const user=await prisma.user.findUnique({where:{id:req.userId}});
  if(!user||!await consumeOtp(req.userId,'securityStepCode',emailCode,purpose(req,action)))fail(400,'Mã email sai, hết hạn hoặc đã sử dụng.');
  if(user.totpEnabled&&(!factorCode||!await consumeAccountFactor(user.id,factorCode)))fail(400,'Mã Authenticator hoặc mã khôi phục không hợp lệ. Yêu cầu mã email mới để thử lại.');
  return user;
}
