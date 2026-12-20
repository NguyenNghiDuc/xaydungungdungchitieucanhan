import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { createWorker } from 'tesseract.js';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { extractReceiptFields } from '../utils/receipt.js';
import { serialize } from '../utils/serialize.js';

const router = Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const receiptDirectory = path.resolve(__dirname, '../../uploads/receipts');
const acceptedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'image/bmp']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => callback(null, acceptedMimeTypes.has(file.mimetype))
});
const extensionForMime = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/tiff': '.tiff',
  'image/bmp': '.bmp'
};

async function recognize(buffer) {
  const worker = await createWorker('eng+vie');
  try {
    const { data } = await worker.recognize(buffer);
    return { text: data.text, confidence: data.confidence, extracted: extractReceiptFields(data.text) };
  } finally {
    await worker.terminate();
  }
}

router.post('/receipts', upload.single('image'), async (req, res, next) => {
  let storageKey;
  try {
    if (!req.file) return res.status(400).json({ message: 'Vui lòng tải ảnh JPEG, PNG, WebP, TIFF hoặc BMP (tối đa 10MB)' });
    const result = await recognize(req.file.buffer);
    await fs.mkdir(receiptDirectory, { recursive: true });
    storageKey = `${crypto.randomUUID()}${extensionForMime[req.file.mimetype]}`;
    await fs.writeFile(path.join(receiptDirectory, storageKey), req.file.buffer, { flag: 'wx', mode: 0o600 });
    const receipt = await prisma.receipt.create({
      data: {
        userId: req.userId,
        storageKey,
        originalName: path.basename(req.file.originalname).slice(0, 255),
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
        ocrText: result.text.slice(0, 20000),
        extracted: result.extracted
      }
    });
    res.status(201).json(serialize({ ...receipt, confidence: result.confidence }));
  } catch (error) {
    if (storageKey) await fs.rm(path.join(receiptDirectory, storageKey), { force: true });
    next(error);
  }
});

router.get('/receipts', async (req, res, next) => {
  try {
    const receipts = await prisma.receipt.findMany({
      where: { userId: req.userId },
      select: {
        id: true, transactionId: true, originalName: true, mimeType: true,
        sizeBytes: true, extracted: true, createdAt: true
      },
      orderBy: { createdAt: 'desc' },
      take: 100
    });
    res.json(serialize(receipts));
  } catch (error) { next(error); }
});

router.get('/receipts/:id/file', async (req, res, next) => {
  try {
    const receipt = await prisma.receipt.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!receipt) return res.status(404).json({ message: 'Hóa đơn không tồn tại' });
    res.type(receipt.mimeType).sendFile(path.join(receiptDirectory, receipt.storageKey), (error) => {
      if (error) next(error);
    });
  } catch (error) { next(error); }
});

router.post('/receipts/:id/attach', async (req, res, next) => {
  try {
    const { transactionId } = z.object({ transactionId: z.string().min(1) }).strict().parse(req.body);
    const [receipt, transaction] = await Promise.all([
      prisma.receipt.findFirst({ where: { id: req.params.id, userId: req.userId } }),
      prisma.transaction.findFirst({ where: { id: transactionId, userId: req.userId } })
    ]);
    if (!receipt || !transaction) return res.status(404).json({ message: 'Hóa đơn hoặc giao dịch không tồn tại' });
    if (receipt.transactionId && receipt.transactionId !== transaction.id) {
      return res.status(409).json({ message: 'Hóa đơn đã được gắn với một giao dịch khác' });
    }
    const updated = await prisma.receipt.update({ where: { id: receipt.id }, data: { transactionId: transaction.id } });
    res.json(serialize(updated));
  } catch (error) { next(error); }
});

router.delete('/receipts/:id', async (req, res, next) => {
  try {
    const receipt = await prisma.receipt.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!receipt) return res.status(404).json({ message: 'Hóa đơn không tồn tại' });
    await prisma.receipt.delete({ where: { id: receipt.id } });
    await fs.rm(path.join(receiptDirectory, receipt.storageKey), { force: true });
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
