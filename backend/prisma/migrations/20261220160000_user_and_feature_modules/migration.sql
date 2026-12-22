-- DropForeignKey
ALTER TABLE `GoalContribution` DROP FOREIGN KEY `GoalContribution_walletId_fkey`;

-- DropIndex
DROP INDEX `GoalContribution_walletId_fkey` ON `GoalContribution`;

-- AlterTable
ALTER TABLE `Category` ADD COLUMN `isDefault` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `GoalContribution` DROP COLUMN `walletId`;

-- AlterTable
ALTER TABLE `Notification` ADD COLUMN `dedupeKey` VARCHAR(190) NULL;

-- CreateTable
CREATE TABLE `DefaultCategory` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `type` ENUM('income', 'expense') NOT NULL,
    `icon` VARCHAR(191) NOT NULL DEFAULT 'category',
    `color` VARCHAR(191) NOT NULL DEFAULT '#10b981',
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `DefaultCategory_name_type_key`(`name`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Notification_dedupeKey_key` ON `Notification`(`dedupeKey`);
