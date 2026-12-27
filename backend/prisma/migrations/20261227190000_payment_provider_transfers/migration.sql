ALTER TABLE `WalletTransfer`
    ADD COLUMN `destinationBankCode` VARCHAR(64) NULL,
    ADD COLUMN `status` ENUM('PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'REVERSED') NOT NULL DEFAULT 'SUCCESS',
    ADD COLUMN `providerName` VARCHAR(64) NULL,
    ADD COLUMN `providerReference` VARCHAR(191) NULL,
    ADD COLUMN `idempotencyKey` VARCHAR(128) NULL,
    ADD COLUMN `requestFingerprint` CHAR(64) NULL,
    ADD COLUMN `environment` ENUM('SANDBOX', 'PRODUCTION') NULL,
    ADD COLUMN `failureCode` VARCHAR(80) NULL,
    ADD COLUMN `failureMessage` VARCHAR(240) NULL,
    ADD COLUMN `processingStartedAt` DATETIME(3) NULL,
    ADD COLUMN `processedAt` DATETIME(3) NULL,
    ADD COLUMN `lastReconciledAt` DATETIME(3) NULL,
    ADD COLUMN `reversedAt` DATETIME(3) NULL;

UPDATE `WalletTransfer`
SET `status` = 'PENDING'
WHERE `toWalletId` IS NULL AND `destinationBankBin` IS NOT NULL AND `providerName` IS NULL;

CREATE UNIQUE INDEX `WalletTransfer_providerReference_key`
    ON `WalletTransfer`(`providerReference`);

CREATE UNIQUE INDEX `WalletTransfer_userId_idempotencyKey_key`
    ON `WalletTransfer`(`userId`, `idempotencyKey`);

CREATE INDEX `WalletTransfer_providerName_status_createdAt_idx`
    ON `WalletTransfer`(`providerName`, `status`, `createdAt`);

CREATE TABLE `PaymentWebhookReceipt` (
    `id` VARCHAR(191) NOT NULL,
    `providerName` VARCHAR(64) NOT NULL,
    `eventId` VARCHAR(191) NOT NULL,
    `transferId` VARCHAR(191) NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'REVERSED') NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processedAt` DATETIME(3) NULL,

    UNIQUE INDEX `PaymentWebhookReceipt_providerName_eventId_key`(`providerName`, `eventId`),
    INDEX `PaymentWebhookReceipt_transferId_receivedAt_idx`(`transferId`, `receivedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
