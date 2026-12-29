import { runWebPush } from './services/web-push.js';
import { runMonthlySummaries } from './services/finance-part-four.js';
import { runAdvancedJobs } from './services/advanced.js';
import app from './app.js';
import { prisma } from './config/prisma.js';
import { runDebtReminders, runDueRecurringTransactions, runGoalReminders } from './services/recurring.service.js';
import { runSmartFinanceReminders } from './services/smart-finance-reminder.service.js';
import { startOllamaReadinessMonitor } from './services/ollama.service.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must be configured');
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters');
}
const sampleSecrets = ['change-this', 'replace-with-a-random-secret', 'local-development-only-secret', 'ci-only-secret'];
if (process.env.NODE_ENV === 'production' && sampleSecrets.some(sample => process.env.JWT_SECRET.includes(sample))) {
  throw new Error('Do not use the example JWT_SECRET in production');
}
const port = Number(process.env.PORT || 4000);
const server = app.listen(port, () => {
  console.log(`SafeSpend API listening on http://localhost:${port}`);
  // AI readiness is monitored in the background; a missing model never blocks API startup.
  startOllamaReadinessMonitor();
});
const scheduleAdvanced = () => runAdvancedJobs().catch(error => console.error('Advanced job failed', error.code));
scheduleAdvanced();
const scheduleReports = () => runMonthlySummaries().catch(error => console.warn('Monthly reports job failed', error.code || error.name));
scheduleReports();
const scheduleWebPush=()=>runWebPush().catch(error=>console.warn('Web Push job failed',error.code||error.name));
scheduleWebPush();
const scheduler = setInterval(async () => {
  scheduleAdvanced();
  scheduleReports();
  scheduleWebPush();
  try {
    await prisma.securityChallenge.deleteMany({where:{expiresAt:{lt:new Date()}}});
    await prisma.securityStepCode.deleteMany({where:{expiresAt:{lt:new Date()}}});
    await prisma.deletedTransaction.deleteMany({ where: { expiresAt: { lte: new Date() } } });
    const recurringRuns = await runDueRecurringTransactions();
    const debtReminders = await runDebtReminders();
    const goalReminders = await runGoalReminders();
    const smartReminders = await runSmartFinanceReminders();
    if (recurringRuns || debtReminders || goalReminders || smartReminders) {
      console.info(`SafeSpend jobs: ${recurringRuns} recurring runs, ${debtReminders} debt reminders, ${goalReminders} goal reminders, ${smartReminders} smart finance reminders`);
    }
  } catch (error) {
    console.error('SafeSpend scheduled job failed', error);
  }
}, 60_000);
scheduler.unref();
runDueRecurringTransactions().catch((error) => console.error('Initial recurring job failed', error));
runGoalReminders().catch((error) => console.error('Initial goal reminder job failed', error));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    clearInterval(scheduler);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  });
}
