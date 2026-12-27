-- AlterTable
ALTER TABLE `Notification` ADD COLUMN `audience` VARCHAR(32) NULL,
    ADD COLUMN `broadcastId` VARCHAR(36) NULL;

-- AlterTable
ALTER TABLE `Ticket` ADD COLUMN `assigneeId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `UserActivityDay` (
    `day` DATE NOT NULL,
    `userId` VARCHAR(191) NOT NULL,

    INDEX `UserActivityDay_userId_idx`(`userId`),
    PRIMARY KEY (`day`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Ticket_assigneeId_status_idx` ON `Ticket`(`assigneeId`, `status`);

-- AddForeignKey
ALTER TABLE `UserActivityDay` ADD CONSTRAINT `UserActivityDay_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_assigneeId_fkey` FOREIGN KEY (`assigneeId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
