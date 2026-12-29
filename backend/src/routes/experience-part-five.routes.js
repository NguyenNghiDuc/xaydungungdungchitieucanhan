import {Router} from 'express';
import {z} from 'zod';
import {rateLimit} from 'express-rate-limit';
import {prisma} from '../config/prisma.js';
import {verifiedEmailRequired} from '../middleware/auth.js';
import {verifyLimit} from '../middleware/auth-limits.js';
import {fail} from '../services/site.js';
import {authorizeStep,stepFields} from '../services/security-step.js';
import {exportPersonalData} from '../services/personal-data.js';
import {webPushConfig,subscriptionSchema,endpointSchema,hashEndpoint} from '../services/web-push.js';

const router=Router();
const handle=fn=>[verifiedEmailRequired,async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(err){next(err);}}];
const searchRate=rateLimit({windowMs:60000,limit:90,standardHeaders:'draft-8',legacyHeaders:false,skip:()=>process.env.NODE_ENV==='test'});
router.get('/web-push/config',...handle(async(req,res)=>{
  const config=webPushConfig();
  const registered=await prisma.webPushSubscription.count({where:{userId:req.userId,sessionId:req.sessionId}});
  res.json({enabled:!!config,publicKey:config?.publicKey||null,registered:registered>0});
}));
router.post('/web-push/subscriptions',...handle(async(req,res)=>{
  if(!webPushConfig())fail(503,'Máy chủ chưa cấu hình Web Push.');
  const {endpoint,keys}=subscriptionSchema.parse(req.body),endpointHash=hashEndpoint(endpoint);
  const fields={endpoint,p256dh:keys.p256dh,auth:keys.auth,userId:req.userId,sessionId:req.sessionId,checkedAt:new Date()};
  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM User WHERE id = ${req.userId} FOR UPDATE`;
    await tx.webPushSubscription.deleteMany({where:{userId:req.userId,sessionId:req.sessionId,endpointHash:{not:endpointHash}}});
    if(await tx.webPushSubscription.count({where:{userId:req.userId}})>=30&&!await tx.webPushSubscription.findFirst({where:{userId:req.userId,endpointHash}}))fail(409,'Đã đạt giới hạn thiết bị nhận thông báo.');
    await tx.webPushSubscription.upsert({where:{endpointHash},create:{endpointHash,...fields},update:fields});
  });
  res.status(201).json({registered:true});
}));
router.delete('/web-push/subscriptions',...handle(async(req,res)=>{
  const {endpoint}=z.object({endpoint:endpointSchema}).strict().parse(req.body);
  await prisma.webPushSubscription.deleteMany({where:{endpointHash:hashEndpoint(endpoint),userId:req.userId,sessionId:req.sessionId}});
  res.status(204).end();
}));
router.post('/personal-data/export',verifyLimit,...handle(async(req,res)=>{
  await authorizeStep(req,'export',z.object(stepFields).strict().parse(req.body));
  const result=await prisma.$transaction(tx=>exportPersonalData(tx,req.userId),{isolationLevel:'RepeatableRead',timeout:45000});
  res.set('Content-Disposition','attachment; filename="safespend-personal-data.json"').json(result);
}));

const querySchema=z.string().trim().min(2).max(80);
export async function searchRecords(db,userId,query,disabled=new Set()){
  const where={userId},contains={contains:query},limit=5;
  const normal=(key,model,path,titleField,fields=[titleField],extra={})=>({key,read:()=>db[model].findMany({where:{...where,...extra,OR:fields.map(field=>({[field]:contains}))},select:{id:true,[titleField]:true},take:limit,orderBy:{id:'desc'}}),map:r=>({id:r.id,title:r[titleField]||'Không tên',path})});
  const specs=[
    normal('wallets','wallet','/wallets','name'),
    normal('categories','category','/categories','name'),
    normal('goals','savingGoal','/goals','name'),
    normal('debts','debt','/debts','counterparty',['counterparty','description']),
    normal('assets','asset','/assets','name',['name','note']),
    normal('investments','investmentHolding','/investments','name',['name','note']),
    normal('longTermPlans','longTermPlan','/long-term-plans','name',['name','note']),
    normal('cards','creditCard','/cards','name'),
    normal('installments','installmentPlan','/installments','name'),
    normal('rules','categoryRule','/rules','keyword'),
    normal('support','ticket','/support','subject'),
    normal('notifications','notification','/notifications','title',['title']),
    {key:'transactions',read:()=>db.transaction.findMany({where:{...where,OR:[{merchant:contains},{note:contains},{labels:{some:{name:contains}}},{category:{name:contains}},{parts:{some:{category:{name:contains}}}}]},select:{id:true,merchant:true,note:true,category:{select:{name:true}}},orderBy:{date:'desc'},take:limit}),map:r=>({id:r.id,title:r.merchant||r.note||r.category?.name||'Giao dịch',path:'/transactions?search='+encodeURIComponent(query)})},
    {key:'recurring',read:()=>db.recurringTransaction.findMany({where:{...where,OR:[{merchant:contains},{note:contains}]},select:{id:true,merchant:true,note:true,isSubscription:true},take:limit,orderBy:{id:'desc'}}),map:r=>({id:r.id,title:r.merchant||r.note||'Chi định kỳ',path:r.isSubscription?'/subscriptions':'/recurring'})},
    {key:'budgets',read:()=>db.budget.findMany({where:{...where,category:{name:contains}},select:{id:true,category:{select:{name:true}}},take:limit,orderBy:{id:'desc'}}),map:r=>({id:r.id,title:r.category.name,path:'/budgets'})},
    {key:'groups',read:()=>db.expenseGroup.findMany({where:{name:contains,OR:[{ownerUserId:userId},{members:{some:{userId,accepted:true}}}]},select:{id:true,name:true,isFamily:true},take:limit,orderBy:{id:'desc'}}),map:r=>({id:r.id,title:r.name,path:r.isFamily?'/family':'/groups'})},
    {key:'ai',read:()=>db.aiConversation.findMany({where:{...where,title:contains},select:{id:true,title:true},take:limit,orderBy:{updatedAt:'desc'}}),map:r=>({id:r.id,title:r.title,path:'/ai'})}
  ];
  const results=await Promise.all(specs.filter(s=>!disabled.has(s.key)).map(async s=>(await s.read()).map(s.map)));
  return results.flat().slice(0,60);
}
router.get('/search',searchRate,...handle(async(req,res)=>{
  const q=querySchema.parse(req.query.q);
  res.json(await searchRecords(prisma,req.userId,q,req.disabledModules));
}));
router.get('/onboarding',...handle(async(req,res)=>{
  const where={userId:req.userId};
  const [user,settings,walletCount,txCount,budgetCount,goalCount,passkeyCount]=await Promise.all([
    prisma.user.findUnique({where:{id:req.userId},select:{totpEnabled:true,twoFactorEnabled:true}}),
    prisma.userSettings.findUnique({where,select:{onboardingDismissedAt:true}}),
    prisma.wallet.count({where}),prisma.transaction.count({where}),prisma.budget.count({where}),prisma.savingGoal.count({where}),prisma.passkey.count({where})
  ]);
  res.json({dismissed:!!settings?.onboardingDismissedAt,steps:{wallet:walletCount>0,transaction:txCount>0,budget:budgetCount>0,goal:goalCount>0,security:!!user?.totpEnabled||!!user?.twoFactorEnabled||passkeyCount>0}});
}));
router.put('/onboarding',...handle(async(req,res)=>{
  const {dismissed}=z.object({dismissed:z.boolean()}).strict().parse(req.body);
  const data={onboardingDismissedAt:dismissed?new Date():null};
  await prisma.userSettings.upsert({where:{userId:req.userId},create:{userId:req.userId,...data},update:data});
  res.json({dismissed});
}));
export default router;
