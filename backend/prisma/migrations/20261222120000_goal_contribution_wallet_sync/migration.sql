ALTER TABLE `GoalContribution`
  ADD COLUMN `walletId` VARCHAR(191) NULL,
  ADD COLUMN `transactionId` VARCHAR(191) NULL;

CREATE UNIQUE INDEX `GoalContribution_transactionId_key` ON `GoalContribution`(`transactionId`);
CREATE INDEX `GoalContribution_walletId_idx` ON `GoalContribution`(`walletId`);

ALTER TABLE `GoalContribution`
  ADD CONSTRAINT `GoalContribution_walletId_fkey`
    FOREIGN KEY (`walletId`) REFERENCES `Wallet`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `GoalContribution_transactionId_fkey`
    FOREIGN KEY (`transactionId`) REFERENCES `Transaction`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
