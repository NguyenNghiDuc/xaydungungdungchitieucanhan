ALTER TABLE `WalletTransfer`
    MODIFY `toWalletId` VARCHAR(191) NULL,
    ADD COLUMN `destinationBankName` VARCHAR(80) NULL,
    ADD COLUMN `destinationBankBin` VARCHAR(6) NULL,
    ADD COLUMN `destinationAccount` VARCHAR(19) NULL,
    ADD COLUMN `destinationAccountName` VARCHAR(100) NULL;
