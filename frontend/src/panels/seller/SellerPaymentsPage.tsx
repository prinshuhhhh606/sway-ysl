import { useCallback, useEffect, useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, Landmark, ShieldCheck, Wallet } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { TableRowsSkeleton } from '../../components/common/SkeletonLoader';
import type { EarningsSummary, TransactionItem } from '../../types/seller.types';

export function SellerPaymentsPage() {
  const [earnings, setEarnings] = useState<EarningsSummary | null>(null);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [txFilter, setTxFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [accountHolderName, setAccountHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [upiId, setUpiId] = useState('');

  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<'UPI' | 'BANK'>('UPI');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const [earnRes, txRes] = await Promise.all([
        sellerApi.getEarnings(),
        sellerApi.getTransactions({ type: txFilter }),
      ]);
      const e = earnRes.data.data;
      setEarnings(e);
      setTransactions(txRes.data.data.transactions || []);
      if (e.bankDetails) {
        setAccountHolderName(e.bankDetails.accountHolderName || '');
        setBankName(e.bankDetails.bankName || '');
        setIfscCode(e.bankDetails.ifscCode || '');
        setUpiId(e.bankDetails.upiId || '');
      }
    } finally {
      setLoading(false);
    }
  }, [txFilter]);

  useEffect(() => {
    loadFinance();
  }, [loadFinance]);

  const handleSaveBankDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await sellerApi.updateProfile({
        bankDetails: {
          accountHolderName,
          bankName,
          ...(accountNumber.trim() ? { accountNumber: accountNumber.trim() } : {}),
          ifscCode,
          upiId,
        },
      });
      setAccountNumber('');
      setFeedback('Payout bank account & UPI details saved securely.');
      await loadFinance();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not save bank details.';
      setError(msg);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await sellerApi.requestPayout({
        amount: Number(payoutAmount),
        method: payoutMethod,
      });
      setPayoutAmount('');
      setFeedback('Payout request submitted! It awaits finance review & approval.');
      await loadFinance();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Payout request failed.';
      setError(msg);
    }
  };

  const cards = [
    { label: 'Total Earnings', value: earnings?.totalEarnings ?? 0, icon: Wallet },
    { label: 'Available Balance', value: earnings?.availableBalance ?? 0, icon: Banknote },
    { label: 'Pending Payments', value: earnings?.pendingPayments ?? 0, icon: CreditCard },
    { label: 'Completed Payments', value: earnings?.completedPayments ?? 0, icon: CheckCircle2 },
    { label: 'Commission / Fees', value: earnings?.commissionFees ?? 0, icon: Landmark },
    { label: 'Refunds', value: earnings?.refunds ?? 0, icon: ShieldCheck },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Payments &amp; Earnings</h2>
          <p className="text-sm text-slate-500">
            Track settled order earnings, platform fees, payouts, and verified settlement accounts.
          </p>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600">
          Razorpay: {earnings?.razorpayConfigured ? 'Configured' : 'Keys Not Configured (Manual Review Flow)'}
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {feedback}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="seller-card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {c.label}
                </span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2.5 text-2xl font-extrabold text-gray-900">
                ₹{c.value.toLocaleString('en-IN')}
              </p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Bank Account & UPI Form */}
        <form onSubmit={handleSaveBankDetails} className="seller-card space-y-4 p-6">
          <div>
            <h3 className="text-base font-bold text-gray-900">Bank Account &amp; UPI Details</h3>
            <p className="text-xs text-slate-500">
              Account numbers are masked automatically. Raw card details or UPI PINs are never stored.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-gray-800">Account Holder Name</label>
              <input
                type="text"
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">Bank Name</label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">
                Account Number {earnings?.bankDetails?.accountNumberMasked ? `(${earnings.bankDetails.accountNumberMasked})` : ''}
              </label>
              <input
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="Enter to set/update"
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">IFSC Code</label>
              <input
                type="text"
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                placeholder="HDFC0001234"
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-gray-800">UPI ID</label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="seller@okaxis"
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
          </div>

          <button type="submit" className="seller-btn-primary rounded-xl px-5 py-2.5 text-xs font-bold">
            Save Settlement Details
          </button>
        </form>

        {/* Payout Request */}
        <form onSubmit={handleRequestPayout} className="seller-card space-y-4 p-6">
          <div>
            <h3 className="text-base font-bold text-gray-900">Request Payout</h3>
            <p className="text-xs text-slate-500">
              Available balance: <strong className="text-orange-600">₹{(earnings?.availableBalance ?? 0).toLocaleString('en-IN')}</strong>
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-800">Transfer Method</label>
            <div className="mt-1.5 grid grid-cols-2 gap-3">
              {(['UPI', 'BANK'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayoutMethod(m)}
                  className={`rounded-xl border py-2.5 text-xs font-bold ${
                    payoutMethod === m
                      ? 'border-orange-500 bg-orange-50 text-orange-700'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {m === 'UPI' ? 'Instant UPI' : 'Bank IMPS / NEFT'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-800">Amount (₹, min ₹100)</label>
            <input
              type="number"
              min={100}
              required
              value={payoutAmount}
              onChange={(e) => setPayoutAmount(e.target.value)}
              placeholder="1000"
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <button type="submit" className="seller-btn-primary w-full rounded-xl py-2.5 text-xs font-bold">
            Request Payout Now
          </button>
        </form>
      </div>

      {/* Transaction & Payout History */}
      <div className="seller-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-gray-900">Transaction &amp; Payout History</h3>
          <select
            value={txFilter}
            onChange={(e) => setTxFilter(e.target.value)}
            className="seller-input rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            <option value="ALL">All Types</option>
            <option value="ORDER_PAYMENT">Order Payments</option>
            <option value="PAYOUT">Payouts</option>
            <option value="REFUND">Refunds</option>
            <option value="PROMOTION_PAYMENT">Promotions</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                <th className="py-2 pr-4">Reference</th>
                <th className="py-2 pr-4">Type</th>
                <th className="py-2 pr-4">Gross</th>
                <th className="py-2 pr-4">Fee</th>
                <th className="py-2 pr-4">Net</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Date</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableRowsSkeleton rows={5} cols={7} theme="seller" />
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-xs text-slate-500">No transactions yet.</td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx._id} className="border-b border-slate-100">
                    <td className="py-3 pr-4 font-mono text-xs font-bold text-gray-900">{tx.reference || tx._id.slice(-8)}</td>
                    <td className="py-3 pr-4 text-xs text-slate-600">{tx.type}</td>
                    <td className="py-3 pr-4">₹{tx.grossAmount.toLocaleString('en-IN')}</td>
                    <td className="py-3 pr-4 text-slate-500">₹{tx.platformFee.toLocaleString('en-IN')}</td>
                    <td className="py-3 pr-4 font-bold text-gray-900">₹{tx.netAmount.toLocaleString('en-IN')}</td>
                    <td className="py-3 pr-4">
                      <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700">
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-3 text-xs text-slate-500">{new Date(tx.createdAt).toLocaleDateString('en-IN')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
