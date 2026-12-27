-- AlterTable
ALTER TABLE `Budget` ADD COLUMN `carriedIn` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `carriedOut` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `rolledAt` DATETIME(3) NULL,
    ADD COLUMN `rolloverEnabled` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `rolloverTarget` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `RecurringTransaction` ADD COLUMN `isSubscription` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `SavingGoal` ADD COLUMN `challengeDays` INTEGER NULL;

-- AlterTable
ALTER TABLE `ExpenseGroup` ADD COLUMN `isFamily` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `ExpenseGroupMember` ADD COLUMN `role` ENUM('viewer', 'contributor', 'editor') NOT NULL DEFAULT 'editor';

-- CreateTable
CREATE TABLE `CategoryRule` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `categoryId` VARCHAR(191) NOT NULL,
    `keyword` VARCHAR(80) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CategoryRule_categoryId_idx`(`categoryId`),
    UNIQUE INDEX `CategoryRule_userId_keyword_key`(`userId`, `keyword`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SyncedDraft` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `draftId` VARCHAR(36) NOT NULL,
    `transactionId` VARCHAR(191) NOT NULL,
    `payloadHash` VARCHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `SyncedDraft_userId_draftId_key`(`userId`, `draftId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `CategoryRule` ADD CONSTRAINT `CategoryRule_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CategoryRule` ADD CONSTRAINT `CategoryRule_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `Category`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SyncedDraft` ADD CONSTRAINT `SyncedDraft_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
