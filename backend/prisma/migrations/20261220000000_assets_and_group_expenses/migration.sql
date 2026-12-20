CREATE TABLE `Asset` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `kind` ENUM('cash_equivalent','vehicle','property','equipment','other') NOT NULL DEFAULT 'other',
  `currentValue` DECIMAL(15,2) NOT NULL,
  `acquiredAt` DATETIME(3) NULL,
  `note` VARCHAR(500) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `Asset_userId_updatedAt_idx` (`userId`, `updatedAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `Asset_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ExpenseGroup` (
  `id` VARCHAR(191) NOT NULL,
  `ownerUserId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `ExpenseGroup_ownerUserId_updatedAt_idx` (`ownerUserId`, `updatedAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `ExpenseGroup_ownerUserId_fkey` FOREIGN KEY (`ownerUserId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ExpenseGroupMember` (
  `id` VARCHAR(191) NOT NULL,
  `groupId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `ExpenseGroupMember_groupId_name_key` (`groupId`, `name`),
  INDEX `ExpenseGroupMember_groupId_idx` (`groupId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `ExpenseGroupMember_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `ExpenseGroup`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `GroupExpense` (
  `id` VARCHAR(191) NOT NULL,
  `groupId` VARCHAR(191) NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `paidById` VARCHAR(191) NOT NULL,
  `spentAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `note` VARCHAR(500) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `GroupExpense_groupId_spentAt_idx` (`groupId`, `spentAt`),
  INDEX `GroupExpense_paidById_idx` (`paidById`),
  PRIMARY KEY (`id`),
  CONSTRAINT `GroupExpense_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `ExpenseGroup`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `GroupExpense_paidById_fkey` FOREIGN KEY (`paidById`) REFERENCES `ExpenseGroupMember`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `GroupExpenseShare` (
  `id` VARCHAR(191) NOT NULL,
  `expenseId` VARCHAR(191) NOT NULL,
  `memberId` VARCHAR(191) NOT NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `isPaid` BOOLEAN NOT NULL DEFAULT false,
  UNIQUE INDEX `GroupExpenseShare_expenseId_memberId_key` (`expenseId`, `memberId`),
  INDEX `GroupExpenseShare_memberId_isPaid_idx` (`memberId`, `isPaid`),
  PRIMARY KEY (`id`),
  CONSTRAINT `GroupExpenseShare_expenseId_fkey` FOREIGN KEY (`expenseId`) REFERENCES `GroupExpense`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `GroupExpenseShare_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `ExpenseGroupMember`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
