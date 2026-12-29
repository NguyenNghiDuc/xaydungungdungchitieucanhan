import {fail} from './site.js';

// Explicitly select profile fields. Business records are scoped using ownership
// or own accepted group membership. Credentials, tokens, storage paths, and
// other people's private group ledgers are intentionally excluded.
export async function exportPersonalData(db,userId){
  const where={userId};
  const user=await db.user.findUnique({where:{id:userId},select:{id:true,name:true,email:true,phoneNumber:true,role:true,emailVerifiedAt:true,createdAt:true,updatedAt:true,twoFactorEnabled:true,totpEnabled:true}});
  if(!user)fail(401,'Tài khoản không tồn tại.');
  const jobs={
    wallets:()=>db.wallet.findMany({where}),
    categories:()=>db.category.findMany({where}),
    transactions:()=>db.transaction.findMany({where,include:{labels:true,parts:true,edits:true}}),
    budgets:()=>db.budget.findMany({where}),
    transfers:()=>db.walletTransfer.findMany({where,omit:{requestFingerprint:true,idempotencyKey:true,providerReference:true}}),
    recurring:()=>db.recurringTransaction.findMany({where,include:{runs:true}}),
    receipts:()=>db.receipt.findMany({where,select:{id:true,transactionId:true,originalName:true,mimeType:true,sizeBytes:true,ocrText:true,extracted:true,createdAt:true}}),
    goals:()=>db.savingGoal.findMany({where,include:{contributions:true}}),
    debts:()=>db.debt.findMany({where,include:{payments:true}}),
    assets:()=>db.asset.findMany({where}),
    investments:()=>db.investmentHolding.findMany({where}),
    longTermPlans:()=>db.longTermPlan.findMany({where}),
    reconciliations:()=>db.walletReconciliation.findMany({where}),
    monthlySummaries:()=>db.monthlySummary.findMany({where}),
    dashboard:()=>db.dashboardPreference.findMany({where}),
    settings:()=>db.userSettings.findMany({where}),
    notifications:()=>db.notification.findMany({where,omit:{dedupeKey:true,broadcastId:true,audience:true}}),
    conversations:()=>db.aiConversation.findMany({where,include:{messages:true}}),
    templates:()=>db.transactionTemplate.findMany({where}),
    installments:()=>db.installmentPlan.findMany({where,include:{periods:true}}),
    creditCards:()=>db.creditCard.findMany({where,include:{entries:true}}),
    exchangeRates:()=>db.exchangeRate.findMany({where}),
    categoryRules:()=>db.categoryRule.findMany({where}),
    trash:()=>db.deletedTransaction.findMany({where}),
    riskAlerts:()=>db.riskAlert.findMany({where,omit:{fingerprint:true}}),
    supportTickets:()=>db.ticket.findMany({where,select:{id:true,subject:true,status:true,createdAt:true,updatedAt:true,messages:true}}),
    groupMemberships:()=>db.expenseGroupMember.findMany({where:{userId,accepted:true},select:{id:true,groupId:true,name:true,role:true,createdAt:true,group:{select:{id:true,name:true,isFamily:true}},shares:{select:{expenseId:true,amount:true,isPaid:true}},paidExpenses:{select:{id:true,groupId:true,title:true,amount:true,spentAt:true,note:true,createdAt:true}}}}),
    ownedGroups:()=>db.expenseGroup.findMany({where:{ownerUserId:userId},select:{id:true,name:true,isFamily:true,createdAt:true,updatedAt:true}}),
    passkeys:()=>db.passkey.findMany({where,select:{name:true,createdAt:true,lastUsedAt:true}}),
    activity:()=>db.userActivityDay.findMany({where})
  };
  const data={};
  // Read inside a repeatable-read transaction, avoiding a silent partial export.
  // Limit total serialized size instead of silently truncating rows.
  let bytes=0;
  for(const [name,read] of Object.entries(jobs)){
    const rows=await read();
    bytes+=Buffer.byteLength(JSON.stringify(rows));
    if(bytes>25*1024*1024)fail(413,'Dữ liệu vượt giới hạn 25 MB. Liên hệ hỗ trợ để xuất bản lớn hơn.');
    data[name]=rows;
  }
  return {format:'safespend-personal-data',version:1,exportedAt:new Date().toISOString(),profile:user,data,excluded:['passwords and authentication secrets','push endpoints and tokens','receipt image files (metadata and OCR included)','other group members’ private data','server-only operational logs']};
}
