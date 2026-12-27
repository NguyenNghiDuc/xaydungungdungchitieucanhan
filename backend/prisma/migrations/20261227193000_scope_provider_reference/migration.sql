DROP INDEX `WalletTransfer_providerReference_key` ON `WalletTransfer`;

CREATE UNIQUE INDEX `WalletTransfer_providerName_providerReference_key`
    ON `WalletTransfer`(`providerName`, `providerReference`);
