import { useState, useEffect, useRef } from 'react';
import { doc, onSnapshot, type Timestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/lib/firebase';
import { Button, Card, Badge, FieldLabel } from './controls';
import { decimal, quantity, useRecords } from './products';

type Proposal = {
  id: string;
  status: string;
  type: string;
  submittedByUid: string;
  createdAt: Timestamp;
  reviewedAt?: Timestamp;
  rejectionReason?: string;
  payload: {
    name: string;
    sku: string;
    barcode: string;
    unit: string;
    category: string;
    productId: string;
    quantityMilli: number;
    currency: string;
    sellingMinor: number;
    minimumStockMilli: number;
    purchaseDate: string;
    paymentStatus: string;
    notes?: string;
    description?: string;
    amountMinor?: number;
    expenseDate?: string;
  };
};
type Private = {
  accountId?: string;
  creditor?: { creditorId: string; creditorName: string; dueDate?: string };
  buyingMinor: number;
  notes?: string;
};
const review = httpsCallable(functions, 'reviewApproval');

function Detail({
  request: r,
  unit,
  done,
}: {
  request: Proposal;
  unit?: string;
  done: (message: string) => void;
}) {
  const [details, setDetails] = useState<Private | null>();
  const [reject, setReject] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'approvalDetails', r.id),
        { includeMetadataChanges: true },
        (s) => {
          setDetails(s.metadata.fromCache ? undefined : s.exists() ? (s.data() as Private) : null);
        },
        () => setDetails(null),
      ),
    [r.id],
  );
  async function decide() {
    if (lock.current) return;
    if (reject && reason.trim().length < 3)
      return setError('Enter a rejection reason of at least three characters.');
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await review({
        requestId: r.id,
        action: reject ? 'reject' : 'approve',
        notes: notes.trim(),
        ...(reject ? { reason: reason.trim() } : {}),
      });
      done(reject ? 'Request rejected.' : 'Request approved.');
    } catch (failure) {
      setError(
        failure instanceof Error &&
          'code' in failure &&
          [
            'functions/already-exists',
            'functions/failed-precondition',
            'functions/invalid-argument',
          ].includes(String(failure.code))
          ? failure.message
          : 'Unable to confirm the review. Check the request status and retry.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const p = r.payload;
  const stock = r.type === 'ADD_STOCK';
  const expense = r.type === 'EXPENSE';
  if (!details) return <p>{details === null ? 'Review details unavailable.' : 'Loading details…'}</p>;
  return (
    <div className="space-y-3 border-t pt-3">
      {expense ? (
        <>
          <p>
            Amount · {p.currency} {decimal(p.amountMinor ?? 0)}
          </p>
          <p>
            Expense date · {p.expenseDate} · Paid from{' '}
            {details.accountId === 'USD_CASH' ? 'USD Cash' : 'USD Online'}
          </p>
          {p.notes && <p>{p.notes}</p>}
          {r.status === 'APPROVED' && <Badge tone="green">Payment posted</Badge>}
        </>
      ) : (
        <>
          <p>
            Quantity · {quantity(p.quantityMilli)} {unit || p.unit}
          </p>
          <p>
            Buying price · {p.currency} {decimal(details.buyingMinor)} per unit
          </p>
        </>
      )}
      {expense ? null : stock ? (
        <>
          <p>
            Purchase date · {p.purchaseDate} ·{' '}
            {details.accountId === 'USD_CASH'
              ? 'USD Cash'
              : details.accountId === 'USD_ONLINE'
                ? 'USD Online'
                : details.creditor
                  ? 'Credit purchase'
                  : 'Unresolved settlement'}
          </p>
          {details.creditor && (
            <p>
              {details.creditor.creditorName} · {details.creditor.creditorId}{' '}
              {details.creditor.dueDate && '· Due ' + details.creditor.dueDate}
            </p>
          )}
          {!details.accountId && !details.creditor && r.status === 'PENDING' && (
            <p>Missing settlement details. Reject and request a new submission.</p>
          )}
          {p.notes && <p>{p.notes}</p>}
          {r.status === 'APPROVED' && (details.accountId || details.creditor) && (
            <Badge tone="green">{details.accountId ? 'Payment posted' : 'Obligation recorded'}</Badge>
          )}
        </>
      ) : (
        <>
          <p>
            {p.category} · SKU {p.sku || 'Automatic'} · Barcode {p.barcode || '—'}
          </p>
          <p>
            Selling price · {p.currency} {decimal(p.sellingMinor)} · Minimum stock{' '}
            {quantity(p.minimumStockMilli ?? 0)}
          </p>
        </>
      )}
      {r.reviewedAt && <p>Reviewed · {r.reviewedAt.toDate().toLocaleString()}</p>}
      {r.rejectionReason && <p>Reason · {r.rejectionReason}</p>}
      {details.notes && <p>Private notes · {details.notes}</p>}
      {r.status === 'PENDING' && (
        <fieldset disabled={busy} className="space-y-3">
          <label className="block">
            <FieldLabel>Private review notes</FieldLabel>
            <textarea
              className="field"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          {reject && (
            <label className="block">
              <FieldLabel>Rejection reason (visible to worker)</FieldLabel>
              <textarea
                className="field"
                required
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!reject && stock && !details.accountId && !details.creditor}
              variant={reject ? 'danger' : 'primary'}
              onClick={decide}
            >
              {busy ? 'Saving…' : reject ? 'Confirm rejection' : 'Approve'}
            </Button>
            <Button
              variant={reject ? 'secondary' : 'danger'}
              onClick={() => {
                setReject(!reject);
                setError('');
              }}
            >
              {reject ? 'Cancel' : 'Reject'}
            </Button>
          </div>
        </fieldset>
      )}
    </div>
  );
}

export default function Approvals({
  requests,
  target,
}: {
  requests?: Record<string, unknown>[];
  target?: string;
}) {
  const people = useRecords<{ id: string; name: string }>('users');
  const products = useRecords<{ id: string; name: string; unit: string; sku: string }>('products');
  const rows = (requests ?? []).filter((r) => r.payload) as Proposal[];
  const [selected, select] = useState(target);
  const [tab, setTab] = useState('PENDING');
  const [message, setMessage] = useState('');
  const status = rows.find((r) => r.id === selected)?.status ?? tab;
  const list = rows.filter((r) => r.status === status);
  useEffect(() => {
    if (selected && people && products)
      document.getElementById('review-' + selected)?.scrollIntoView({ block: 'nearest' });
  }, [selected, people, products, requests]);
  if (requests?.[0]?.error || people === null || products === null)
    return <p role="alert">Unable to load requests. Check access.</p>;
  if (!requests || !people || !products) return <p>Loading requests…</p>;
  return (
    <section className="space-y-3 text-xs [overflow-wrap:anywhere]">
      <div className="flex flex-wrap gap-2">
        {['Pending', 'Approved', 'Rejected'].map((label) => (
          <Button
            key={label}
            variant={status === label.toUpperCase() ? 'primary' : 'secondary'}
            onClick={() => {
              select(undefined);
              setTab(label.toUpperCase());
              setMessage('');
            }}
          >
            {label} ({rows.filter((r) => r.status === label.toUpperCase()).length})
          </Button>
        ))}
      </div>
      {message && <p role="status">{message}</p>}
      {!list.length && <Card className="p-4">No {status.toLowerCase()} requests.</Card>}
      {list.map((r) => {
        const product = products.find((p) => p.id === r.payload.productId);
        const name = people.find((u) => u.id === r.submittedByUid)?.name;
        return (
          <Card key={r.id} className="space-y-3 p-4">
            <button
              id={'review-' + r.id}
              aria-expanded={selected === r.id}
              className="block w-full text-left"
              onClick={() => {
                select(selected === r.id ? undefined : r.id);
                setTab(status);
                setMessage('');
              }}
            >
              <strong className="text-[#174A24]">
                {r.type === 'NEW_PRODUCT' ? 'New product' : r.type === 'EXPENSE' ? 'Expense' : 'Add stock'} ·{' '}
                {r.payload.description ||
                  r.payload.name || (product ? product.name + ' · ' + product.sku : r.payload.productId)}
              </strong>
              <span className="mt-1 block text-[#56625a]">
                {name || r.submittedByUid} · {r.createdAt.toDate().toLocaleString()}
              </span>
            </button>
            {selected === r.id && (
              <Detail
                request={r}
                unit={product?.unit}
                done={(m) => {
                  setMessage(m);
                  select(undefined);
                  setTab('PENDING');
                }}
              />
            )}
          </Card>
        );
      })}
    </section>
  );
}
