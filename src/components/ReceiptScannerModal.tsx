import React, { useState, useMemo, useRef, useCallback } from 'react';
import { Roommate, Expense, ReceiptItem } from '../types';
import { sanitizeText, sanitizeNote, validateAmount } from '../utils/security';
import { getTodayIsoDate } from '../utils/format';
import { useEscapeKey } from '../hooks/useEscapeKey';
import {
  X,
  Camera,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Plus,
  Receipt,
  Search,
  Check,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';
import {
  compressImageForOcr,
  parseReceiptImage,
  parseReceiptText,
  ParsedReceiptResult,
} from '../lib/gemini';
import { getSupabaseClient } from '../lib/supabase';
import { useFeedback } from './feedbackContext';

interface ReceiptScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  roommates: Roommate[];
  activeUserId: string;
  onSaveExpense: (expense: Omit<Expense, 'id' | 'createdAt'>) => void;
}

export const ReceiptScannerModal: React.FC<ReceiptScannerModalProps> = ({
  isOpen,
  onClose,
  roommates,
  activeUserId,
  onSaveExpense,
}) => {
  const { toast } = useFeedback();
  // Mode / Step: 'INPUT' | 'PROCESSING' | 'REVIEW'
  const [step, setStep] = useState<'INPUT' | 'PROCESSING' | 'REVIEW'>('INPUT');
  const [activeTab, setActiveTab] = useState<'CAMERA' | 'TEXT'>('CAMERA');

  // Parsing state
  const [loadingMessage, setLoadingMessage] = useState('Extracting receipt items with Gemini Flash...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Review & Split state
  const [storeName, setStoreName] = useState('Supermarket');
  const [billDate, setBillDate] = useState(getTodayIsoDate);
  const [paidBy, setPaidBy] = useState(activeUserId || roommates[0]?.id || '');
  const [receiptTotal, setReceiptTotal] = useState<number>(0);
  const [items, setItems] = useState<ReceiptItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [rawText, setRawText] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Reset modal on close
  const handleClose = useCallback(() => {
    setStep('INPUT');
    setErrorMessage(null);
    onClose();
  }, [onClose]);

  useEscapeKey(isOpen, handleClose);

  // Helper to load parsed result into Review state
  const loadParsedResult = (result: ParsedReceiptResult) => {
    try {
      const cleanStore = result?.storeName || 'Supermarket';
      setStoreName(cleanStore);
      if (result?.date) setBillDate(result.date);
      const total = typeof result?.totalAmount === 'number' && !isNaN(result.totalAmount) ? result.totalAmount : 0;
      setReceiptTotal(total);

      // Default all items to shared equally by all active roommates
      const allRoommateIds = (roommates || []).map((r) => r.id);
      const defaultAssigned = allRoommateIds.length > 0 ? allRoommateIds : (activeUserId ? [activeUserId] : ['self']);
      const rawList = Array.isArray(result?.items) ? result.items : [];

      const mappedItems: ReceiptItem[] = rawList.length > 0
        ? rawList.map((item, idx) => ({
            id: `item_${Date.now()}_${idx}`,
            name: item.name || 'Grocery Item',
            price: typeof item.price === 'number' && !isNaN(item.price) ? item.price : 0,
            quantity: item.quantity || 1,
            assignedTo: [...defaultAssigned],
          }))
        : [
            {
              id: `item_${Date.now()}_0`,
              name: `${cleanStore} Bill`,
              price: total,
              quantity: 1,
              assignedTo: [...defaultAssigned],
            },
          ];

      setItems(mappedItems);
      setStep('REVIEW');
      setErrorMessage(null);
    } catch (e: any) {
      console.error('Error in loadParsedResult:', e);
      setStep('REVIEW');
    }
  };

  // Handle Photo / Image Upload (Camera or Gallery)
  const processFile = async (file: File) => {
    if (!getSupabaseClient()) {
      setErrorMessage('Receipt scanning requires an active Supabase connection.');
      return;
    }

    try {
      setStep('PROCESSING');
      setLoadingMessage('Compressing and preparing image...');
      setErrorMessage(null);

      const { base64, mimeType } = await compressImageForOcr(file, 1600, 0.85);

      setLoadingMessage('Gemini AI is reading 30+ items, prices & quantities...');
      const parsed = await parseReceiptImage(base64, mimeType);

      // If items are empty, create a single bill item so user can still split
      if (!parsed.items || parsed.items.length === 0) {
        parsed.items = [
          {
            name: `${parsed.storeName || 'Supermarket'} Bill`,
            price: parsed.totalAmount > 0 ? parsed.totalAmount : 0,
            quantity: 1,
          },
        ];
      }

      setLoadingMessage('Success! Loading items into split matrix...');
      loadParsedResult(parsed);
    } catch (err: any) {
      console.error('OCR Error:', err);
      // Guarantee modal proceeds to REVIEW even if OCR had an issue, allowing manual review
      const allRoommateIds = (roommates || []).map((r) => r.id);
      const defaultAssigned = allRoommateIds.length > 0 ? allRoommateIds : (activeUserId ? [activeUserId] : ['self']);
      setStoreName('Supermarket');
      setReceiptTotal(0);
      setItems([
        {
          id: `item_${Date.now()}_0`,
          name: 'Supermarket Bill',
          price: 0,
          quantity: 1,
          assignedTo: [...defaultAssigned],
        },
      ]);
      setStep('REVIEW');
      setErrorMessage(err.message || 'Receipt could not be fully auto-read. You can enter or adjust amounts below.');
    } finally {
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await processFile(file);
    }
  };

  // Handle Pasted Bill Text
  const handleTextParse = async () => {
    if (!rawText.trim()) {
      setErrorMessage('Please paste bill text or receipt contents first.');
      return;
    }

    if (!getSupabaseClient()) {
      setErrorMessage('Receipt scanning requires an active Supabase connection.');
      return;
    }

    try {
      setStep('PROCESSING');
      setLoadingMessage('Gemini AI is extracting items from bill text...');
      setErrorMessage(null);

      const parsed = await parseReceiptText(rawText);

      if (parsed.items.length === 0) {
        parsed.items = [
          {
            name: `${parsed.storeName || 'Supermarket'} Bill`,
            price: parsed.totalAmount > 0 ? parsed.totalAmount : 0,
            quantity: 1,
          },
        ];
      }

      loadParsedResult(parsed);
    } catch (err: any) {
      console.error('Text Parse Error:', err);
      setStep('INPUT');
      setErrorMessage(err.message || 'Failed to parse text. Please try again.');
    }
  };

  // --- ITEM MATRIX ACTIONS ---

  // Toggle roommate on an item
  const handleToggleRoommateOnItem = (itemId: string, userId: string) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const exists = item.assignedTo.includes(userId);
        let newAssigned: string[];
        if (exists) {
          // If it's the last one, don't allow 0 people, keep it
          if (item.assignedTo.length <= 1) return item;
          newAssigned = item.assignedTo.filter((id) => id !== userId);
        } else {
          newAssigned = [...item.assignedTo, userId];
        }
        return { ...item, assignedTo: newAssigned };
      })
    );
  };

  // Assign item to ONLY this roommate (one-tap personal item)
  const handleAssignOnlyTo = (itemId: string, userId: string) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return { ...item, assignedTo: [userId] };
      })
    );
  };

  // Assign item to EVERYONE
  const handleAssignToAll = (itemId: string) => {
    const allIds = roommates.map((r) => r.id);
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return { ...item, assignedTo: [...allIds] };
      })
    );
  };

  // Batch: Assign ALL items to ALL roommates
  const handleResetAllToEveryone = () => {
    const allIds = roommates.map((r) => r.id);
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        assignedTo: [...allIds],
      }))
    );
  };

  // Update item field
  const handleUpdateItem = (itemId: string, field: 'name' | 'price' | 'quantity', value: any) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        if (field === 'price') {
          return { ...item, price: Math.max(0, parseFloat(value) || 0) };
        }
        if (field === 'quantity') {
          return { ...item, quantity: Math.max(1, parseInt(value) || 1) };
        }
        return { ...item, [field]: value };
      })
    );
  };

  // Delete item
  const handleDeleteItem = (itemId: string) => {
    setItems((prev) => prev.filter((item) => item.id !== itemId));
  };

  // Add new blank item
  const handleAddNewItem = () => {
    const allIds = roommates.map((r) => r.id);
    const newItem: ReceiptItem = {
      id: `item_${Date.now()}`,
      name: 'New Grocery Item',
      price: 50,
      quantity: 1,
      assignedTo: [...allIds],
    };
    setItems((prev) => [newItem, ...prev]);
  };

  // --- CALCULATIONS ---

  // Sum of individual items
  const itemsSum = useMemo(() => {
    return Math.round(items.reduce((acc, item) => acc + item.price, 0) * 100) / 100;
  }, [items]);

  // Difference between receipt total and items sum (discounts, taxes, carry bags)
  const difference = useMemo(() => {
    return Math.round((receiptTotal - itemsSum) * 100) / 100;
  }, [receiptTotal, itemsSum]);

  // Reconcile: Adjust receipt total to match items sum
  const handleSyncTotalToItems = () => {
    setReceiptTotal(itemsSum);
  };

  // Reconcile: Distribute difference across all items equally
  const handleDistributeDifference = () => {
    if (items.length === 0 || Math.abs(difference) < 0.1) return;
    const diffPerItem = difference / items.length;
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        price: Math.max(0, Math.round((item.price + diffPerItem) * 100) / 100),
      }))
    );
  };

  // Roommate shares calculation
  const roommateExactShares = useMemo(() => {
    const shares: Record<string, number> = {};
    roommates.forEach((r) => (shares[r.id] = 0));

    items.forEach((item) => {
      if (!item.assignedTo || item.assignedTo.length === 0) return;
      const splitAmount = item.price / item.assignedTo.length;
      item.assignedTo.forEach((userId) => {
        if (shares[userId] !== undefined) {
          shares[userId] += splitAmount;
        }
      });
    });

    // Round each share to 2 decimal places
    const roundedShares: Record<string, number> = {};
    Object.keys(shares).forEach((uid) => {
      roundedShares[uid] = Math.round(shares[uid] * 100) / 100;
    });

    return roundedShares;
  }, [items, roommates]);

  // Final Master Expense Save
  const handleSaveMasterExpense = () => {
    if (items.length === 0) {
      toast.warning('Cannot save an empty receipt. Please add at least 1 item.');
      return;
    }

    const cleanStore = sanitizeText(storeName, 40) || 'Supermarket';
    const cleanItems = items.map((i) => ({
      ...i,
      name: sanitizeText(i.name, 80),
      price: Math.max(0, Math.round(i.price * 100) / 100),
    }));

    const finalAmount = receiptTotal > 0 ? receiptTotal : itemsSum;
    const amtCheck = validateAmount(finalAmount);
    if (!amtCheck.valid) {
      toast.warning(amtCheck.error || 'Please enter a valid receipt amount.');
      return;
    }

    // Auto-reconcile discrepancy between receiptTotal and itemsSum (e.g. taxes, delivery fees, discounts)
    if (receiptTotal > 0 && Math.abs(receiptTotal - itemsSum) >= 0.01) {
      const diff = Math.round((receiptTotal - itemsSum) * 100) / 100;
      cleanItems.push({
        id: `recon-${Date.now()}`,
        name: diff > 0 ? 'Taxes, Delivery & Fees' : 'Receipt Discounts & Offers',
        price: diff,
        quantity: 1,
        assignedTo: roommates.map((r) => r.id),
      });
    }

    // Recalculate exact shares with auto-reconciled items
    const rawShares: Record<string, number> = {};
    roommates.forEach((r) => (rawShares[r.id] = 0));

    cleanItems.forEach((item) => {
      if (!item.assignedTo || item.assignedTo.length === 0) return;
      const splitAmount = item.price / item.assignedTo.length;
      item.assignedTo.forEach((userId) => {
        if (rawShares[userId] !== undefined) {
          rawShares[userId] += splitAmount;
        }
      });
    });

    const reconciledShares: Record<string, number> = {};
    let allocatedSum = 0;
    roommates.forEach((r) => {
      const rounded = Math.round((rawShares[r.id] || 0) * 100) / 100;
      reconciledShares[r.id] = rounded;
      allocatedSum += rounded;
    });

    const participatingRoommates = roommates
      .filter((r) => (reconciledShares[r.id] || 0) > 0)
      .map((r) => r.id);

    // Attribute any 1-cent residual rounding difference to ensure sum(reconciledShares) === amtCheck.cleanAmount
    const centsDiff = Math.round((amtCheck.cleanAmount - allocatedSum) * 100) / 100;
    if (centsDiff !== 0 && participatingRoommates.length > 0) {
      const adjustId = participatingRoommates[0];
      reconciledShares[adjustId] = Math.round((reconciledShares[adjustId] + centsDiff) * 100) / 100;
    }

    // Format item summary for the note
    const topItemsList = cleanItems
      .slice(0, 8)
      .map((i) => `${i.name} (₹${i.price})`)
      .join(', ');
    const noteSummary = sanitizeNote(
      `Itemized Bill (${cleanItems.length} items): ${topItemsList}${
        cleanItems.length > 8 ? ` and ${cleanItems.length - 8} more...` : ''
      }`,
      300
    );

    onSaveExpense({
      title: `${cleanStore} Bill (${cleanItems.length} items)`,
      amount: amtCheck.cleanAmount,
      category: 'groceries',
      paidBy: paidBy || activeUserId || roommates[0]?.id,
      splitAmong: participatingRoommates.length > 0 ? participatingRoommates : roommates.map((r) => r.id),
      splitType: 'EXACT',
      exactAmounts: reconciledShares,
      items: cleanItems,
      date: billDate || new Date().toISOString().split('T')[0],
      note: noteSummary,
    });

    handleClose();
  };

  if (!isOpen) return null;

  // Filter items for search
  const filteredItems = items.filter((item) =>
    item.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="Supermarket Bill Scanner"
      onClick={handleClose}
    >
      <div
        className="relative w-full max-w-2xl bg-slate-900 border border-white/10 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-4 py-3 sm:px-5 sm:py-4 border-b border-white/10 flex items-center justify-between bg-slate-850/90 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-2xl bg-gradient-to-tr from-amber-500 to-yellow-400 flex items-center justify-center text-slate-950 font-bold shadow-md shadow-amber-500/20 text-base sm:text-lg shrink-0">
              🧾
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-sm sm:text-base font-black text-white leading-tight truncate">
                  Supermarket Bill Scanner
                </h3>
                <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 font-mono">
                  Gemini Flash ⚡
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                Split 30+ grocery items effortlessly with AI vision
              </p>
            </div>
          </div>

          {/* Close Button */}
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close receipt scanner"
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0 ml-2"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Global Error Notification */}
        {errorMessage && (
          <div className="mx-4 mt-3 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
            <button
              onClick={() => setErrorMessage(null)}
              className="text-rose-400 hover:text-rose-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* --- STEP 1: INPUT MODES --- */}
        {step === 'INPUT' && (
          <div className="p-5 sm:p-6 overflow-y-auto space-y-6 flex-1">
            {/* Input Mode Selector Tabs */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-950 border border-white/5">
              <button
                type="button"
                onClick={() => setActiveTab('CAMERA')}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  activeTab === 'CAMERA'
                    ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>Snap / Upload Receipt</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('TEXT')}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  activeTab === 'TEXT'
                    ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Paste Order Text</span>
              </button>
            </div>

            {/* TAB 1: CAMERA / FILE UPLOAD */}
            {activeTab === 'CAMERA' && (
              <div className="space-y-4">
                {/* Hidden input for Camera: capture="environment" launches camera directly */}
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileUpload}
                  className="hidden"
                  id="receipt-camera-input"
                />

                {/* Hidden input for Gallery / Existing Photos: standard file chooser */}
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                  id="receipt-gallery-input"
                />

                {/* Mobile & Quick Actions: 2 Distinct Choice Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Take Photo button */}
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="group relative flex flex-col items-center justify-center p-5 sm:p-6 rounded-2xl border border-amber-500/30 hover:border-amber-400 bg-amber-500/10 hover:bg-amber-500/15 active:scale-[0.98] transition-all space-y-3 text-center cursor-pointer shadow-lg shadow-amber-500/5"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-500 to-yellow-300 flex items-center justify-center shadow-md shadow-amber-500/30 group-hover:scale-105 transition-transform text-slate-950">
                      <Camera className="w-7 h-7" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-white flex items-center justify-center gap-1.5">
                        <span>Take Photo</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30 font-medium">Camera</span>
                      </p>
                      <p className="text-xs text-slate-400">
                        Snap a live paper receipt with your phone camera
                      </p>
                    </div>
                  </button>

                  {/* Choose from Gallery / Files button */}
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="group relative flex flex-col items-center justify-center p-5 sm:p-6 rounded-2xl border border-sky-500/30 hover:border-sky-400 bg-sky-500/10 hover:bg-sky-500/15 active:scale-[0.98] transition-all space-y-3 text-center cursor-pointer shadow-lg shadow-sky-500/5"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-sky-400 to-blue-500 flex items-center justify-center shadow-md shadow-sky-500/30 group-hover:scale-105 transition-transform text-white">
                      <ImageIcon className="w-7 h-7" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-white flex items-center justify-center gap-1.5">
                        <span>Upload from Gallery</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-400/20 text-sky-300 border border-sky-400/30 font-medium">Photos</span>
                      </p>
                      <p className="text-xs text-slate-400">
                        Choose existing receipt photo, screenshot, or file
                      </p>
                    </div>
                  </button>
                </div>

                {/* Drag and Drop / Desktop Browse dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file && file.type.startsWith('image/')) {
                      await processFile(file);
                    }
                  }}
                  onClick={() => galleryInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-4 sm:p-5 text-center cursor-pointer transition-all flex flex-col sm:flex-row items-center justify-center gap-3 ${
                    isDragging
                      ? 'border-amber-400 bg-amber-500/15'
                      : 'border-white/10 hover:border-amber-500/40 bg-slate-950/40 hover:bg-slate-950/70'
                  }`}
                >
                  <div className="p-2 rounded-xl bg-slate-800 text-slate-300 border border-white/5">
                    <Upload className="w-4 h-4" />
                  </div>
                  <div className="text-xs text-slate-400 text-center sm:text-left">
                    <span className="text-slate-200 font-medium">Or drag & drop receipt file here</span>
                    <span className="hidden sm:inline text-slate-500"> • </span>
                    <span className="block sm:inline text-slate-500 text-[11px]">Supports JPG, PNG, WEBP</span>
                  </div>
                </div>

                {/* Helpful Tip */}
                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-white/5 flex items-start gap-3">
                  <div className="p-1.5 rounded-xl bg-amber-500/10 text-amber-400 shrink-0 mt-0.5">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="text-[11px] text-slate-300 space-y-0.5">
                    <span className="font-bold text-white">How it works:</span>
                    <p className="text-slate-400">
                      Gemini Flash Vision reads all 30+ items in a single scan, detects quantities and prices, and generates an interactive matrix so everyone pays only for what they consumed.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: PASTE TEXT */}
            {activeTab === 'TEXT' && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 flex items-center justify-between">
                    <span>Paste Order Text / Digital Invoice</span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      Blinkit / Zepto / Swiggy / SMS / Email
                    </span>
                  </label>
                  <textarea
                    rows={7}
                    placeholder={`Paste bill text or order summary here, e.g.:\n\n1. Heritage Milk 500ml - ₹32\n2. Aashirvaad Atta 5kg - ₹285\n3. Red Bull 250ml - ₹125\nTotal: ₹442`}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    className="w-full p-3.5 rounded-2xl bg-slate-950 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono resize-none leading-relaxed"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleTextParse}
                  className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-all shadow-lg shadow-amber-500/20 active:scale-98 flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Extract Items with Flash AI</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* --- STEP 2: PROCESSING / SCANNING ANIMATION --- */}
        {step === 'PROCESSING' && (
          <div className="p-12 flex flex-col items-center justify-center space-y-6 text-center flex-1 my-auto">
            {/* Pulsing Scan Animation */}
            <div className="relative w-24 h-24">
              <div className="absolute inset-0 rounded-3xl bg-amber-500/20 animate-ping" />
              <div className="relative w-full h-full rounded-3xl bg-gradient-to-tr from-amber-500 to-yellow-300 flex items-center justify-center text-slate-950 shadow-2xl shadow-amber-500/40">
                <Receipt className="w-12 h-12 animate-pulse" />
              </div>
            </div>

            <div className="space-y-2 max-w-sm">
              <h4 className="text-base font-extrabold text-white">
                Reading Supermarket Receipt
              </h4>
              <p className="text-xs text-slate-400 font-medium">
                {loadingMessage}
              </p>
            </div>

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950 border border-white/10 text-[10px] text-amber-300 font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Google Gemini Flash Vision • Secure Server Proxy</span>
            </div>
          </div>
        )}

        {/* --- STEP 3: INTERACTIVE REVIEW & SPLIT MATRIX --- */}
        {step === 'REVIEW' && (
          <div className="flex flex-col flex-1 overflow-hidden">
            {/* Top Review Metadata Bar */}
            <div className="px-5 py-3 bg-slate-950/80 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 flex-wrap">
                {/* Store Name */}
                <div className="space-y-0.5">
                  <span className="text-[10px] uppercase font-bold text-slate-500">Store / Bill</span>
                  <input
                    type="text"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    className="text-xs font-bold text-white bg-transparent border-b border-white/20 focus:outline-none focus:border-amber-400 max-w-[140px]"
                  />
                </div>

                {/* Date */}
                <div className="space-y-0.5">
                  <span className="text-[10px] uppercase font-bold text-slate-500">Date</span>
                  <input
                    type="date"
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
                    className="text-xs font-bold text-slate-300 bg-transparent border-b border-white/20 focus:outline-none focus:border-amber-400 max-w-[110px]"
                  />
                </div>

                {/* Who Paid */}
                <div className="space-y-0.5">
                  <span className="text-[10px] uppercase font-bold text-slate-500">Paid By</span>
                  <select
                    value={paidBy}
                    onChange={(e) => setPaidBy(e.target.value)}
                    className="text-xs font-bold text-amber-300 bg-slate-900 rounded-lg px-2 py-1 border border-white/15 focus:outline-none focus:border-amber-400"
                  >
                    {roommates.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.avatar} {r.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Total Summary Badge */}
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-slate-500">Bill Total</span>
                <div className="flex items-center gap-1.5 justify-end">
                  <span className="text-base font-black text-amber-300">
                    ₹{receiptTotal.toFixed(2)}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    ({items.length} items)
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Action & Search Bar */}
            <div className="px-5 py-2.5 bg-slate-900/90 border-b border-white/5 flex items-center justify-between gap-3 shrink-0">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  placeholder="Search items (e.g. Milk, Red Bull)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetAllToEveryone}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold border border-white/10 transition-all"
                  title="Make all items split equally among all flatmates"
                >
                  Split All Equally
                </button>

                <button
                  type="button"
                  onClick={handleAddNewItem}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-bold border border-amber-500/30 transition-all"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Item</span>
                </button>
              </div>
            </div>

            {/* Reconciliation alert if items sum differs from receipt total */}
            {Math.abs(difference) > 0.5 && (
              <div className="px-5 py-2 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between text-xs text-amber-300 shrink-0">
                <div className="flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    Items sum (₹{itemsSum}) differs by ₹{Math.abs(difference)}{' '}
                    {difference > 0 ? '(tax/bag fee)' : '(discount)'}.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDistributeDifference}
                    className="underline text-[11px] font-bold hover:text-white"
                  >
                    Distribute difference
                  </button>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={handleSyncTotalToItems}
                    className="underline text-[11px] font-bold hover:text-white"
                  >
                    Match items sum
                  </button>
                </div>
              </div>
            )}

            {/* Scrollable Itemized Matrix List */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
              {filteredItems.length === 0 ? (
                <div className="text-center py-12 text-slate-500 text-xs space-y-2">
                  <p>No items found matching "{searchQuery}"</p>
                  <button
                    onClick={() => setSearchQuery('')}
                    className="text-amber-400 underline font-semibold"
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                filteredItems.map((item, index) => {
                  const isAllSelected = item.assignedTo.length === roommates.length;
                  const perPerson =
                    item.assignedTo.length > 0 ? item.price / item.assignedTo.length : item.price;

                  return (
                    <div
                      key={item.id}
                      className="p-3 sm:p-3.5 rounded-2xl bg-slate-950/70 border border-white/5 hover:border-white/10 space-y-2.5 transition-all"
                    >
                      {/* Item Top: Name, Quantity, Price, Delete */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <span className="text-[10px] font-bold text-slate-500 shrink-0">
                            #{index + 1}
                          </span>
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) => handleUpdateItem(item.id, 'name', e.target.value)}
                            className="bg-transparent text-xs sm:text-sm font-bold text-white border-b border-transparent hover:border-white/20 focus:border-amber-400 focus:outline-none flex-1 truncate"
                          />
                        </div>

                        {/* Price & Delete */}
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1 bg-slate-900 px-2 py-1 rounded-xl border border-white/10">
                            <span className="text-xs text-amber-400 font-bold">₹</span>
                            <input
                              type="number"
                              step="any"
                              value={item.price}
                              onChange={(e) => handleUpdateItem(item.id, 'price', e.target.value)}
                              className="w-16 bg-transparent text-xs sm:text-sm font-black text-white text-right focus:outline-none"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="p-1 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="Remove item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Item Bottom: Roommate Assignment Selector Chips */}
                      <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-white/5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Quick 'ALL' button */}
                          <button
                            type="button"
                            onClick={() => handleAssignToAll(item.id)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all border ${
                              isAllSelected
                                ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                                : 'bg-slate-900 text-slate-400 border-white/5 hover:text-white'
                            }`}
                          >
                            All ({roommates.length})
                          </button>

                          {/* Individual Roommate Chips */}
                          {roommates.map((r) => {
                            const isAssigned = item.assignedTo.includes(r.id);
                            return (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => handleToggleRoommateOnItem(item.id, r.id)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  handleAssignOnlyTo(item.id, r.id);
                                }}
                                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold transition-all border ${
                                  isAssigned
                                    ? 'bg-slate-800 text-white border-amber-500/50 shadow-sm'
                                    : 'bg-slate-900/60 text-slate-500 border-white/5 opacity-50 hover:opacity-100'
                                }`}
                                title={`Click to toggle ${r.name}. Right-click to assign ONLY to ${r.name}.`}
                              >
                                <span>{r.avatar}</span>
                                <span>{r.name}</span>
                                {isAssigned && <Check className="w-2.5 h-2.5 text-amber-400" />}
                              </button>
                            );
                          })}
                        </div>

                        {/* Split share preview */}
                        <div className="text-[10px] text-slate-400 font-medium ml-auto">
                          {item.assignedTo.length === 1 ? (
                            <span className="text-amber-300 font-bold">Personal Item</span>
                          ) : (
                            <span>
                              ₹{perPerson.toFixed(1)} × {item.assignedTo.length} flatmates
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Live Shares Footer */}
            <div className="p-4 sm:p-5 bg-slate-950 border-t border-white/10 space-y-4 shrink-0">
              {/* Individual Shares Grid */}
              <div className="space-y-1.5">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500">
                  Calculated Shares for this Bill:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {roommates.map((r) => {
                    const share = roommateExactShares[r.id] || 0;
                    const isPayer = paidBy === r.id;

                    return (
                      <div
                        key={r.id}
                        className={`p-2 rounded-xl border transition-all text-xs flex items-center justify-between ${
                          share > 0
                            ? 'bg-slate-900 border-white/10'
                            : 'bg-slate-900/40 border-white/5 opacity-40'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="text-sm">{r.avatar}</span>
                          <span className="text-slate-300 font-medium truncate">{r.name}</span>
                        </div>
                        <div className="text-right">
                          <span className="font-bold text-amber-300">₹{share.toFixed(0)}</span>
                          {isPayer && (
                            <span className="block text-[9px] text-emerald-400 font-bold">
                              Paid Bill
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setStep('INPUT')}
                  className="px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white text-xs font-bold border border-white/10 transition-all"
                >
                  Rescan / Change
                </button>

                <button
                  type="button"
                  onClick={handleSaveMasterExpense}
                  className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300 hover:from-amber-400 hover:to-yellow-200 text-slate-950 text-xs sm:text-sm font-black transition-all shadow-xl shadow-amber-500/25 active:scale-98 flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save Master Bill (₹{receiptTotal > 0 ? receiptTotal.toFixed(0) : itemsSum})</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
