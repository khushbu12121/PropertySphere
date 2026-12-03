import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Badge, EmptyState, ErrorState, Pagination } from '@/components/ui';
import { ListingCard } from '@/components/ListingCard';
import { PayModal } from '@/components/PayModal';
import { ToastProvider } from '@/components/toast';
import { inr, label } from '@/lib/format';
import { navFor } from '@/lib/nav';
import { api, ApiError } from '@/lib/api';

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);

describe('UI primitives', () => {
  it('Badge maps statuses to readable labels and tones', () => {
    render(<Badge status="pending_signature" />);
    const el = screen.getByText('Pending Signature');
    expect(el.className).toMatch(/violet/);
    render(<Badge status="overdue" />);
    expect(screen.getByText('Overdue').className).toMatch(/rose/);
  });

  it('ErrorState shows message and request id, retry is clickable', () => {
    const retry = vi.fn();
    render(<ErrorState error={{ message: 'Boom', requestId: 'req-123' }} retry={retry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Boom');
    expect(screen.getByText(/req-123/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });

  it('EmptyState and Pagination', () => {
    const onPage = vi.fn();
    render(<><EmptyState title="Nothing here" /><Pagination meta={{ page: 1, totalPages: 3, total: 30 }} onPage={onPage} /></>);
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPage).toHaveBeenCalledWith(2);
  });
});

describe('ListingCard', () => {
  it('renders price, layout and location', () => {
    render(<ListingCard l={{ id: 'l1', title: 'Skyline · A-204', asking_rent: 52000, available_from: '2020-01-01', status: 'published', unit_id: 'u', unit_number: 'A-204', bedrooms: 3, bathrooms: 3, area_sqft: 1620, security_deposit: 1, unit_status: 'vacant', property_id: 'p', property_name: 'Skyline', property_type: 'apartment', address: '14 Residency Rd', city: 'Bengaluru', state: 'KA', amenities: [], distance_km: 1.234 }} />);
    expect(screen.getByText('Skyline · A-204')).toBeInTheDocument();
    expect(screen.getByText('3 Bed')).toBeInTheDocument();
    expect(screen.getByText('Available now')).toBeInTheDocument();
    expect(screen.getByText('1.2 km')).toBeInTheDocument();
    expect(screen.getByTestId('listing-card')).toHaveAttribute('href', '/listings/l1');
  });
});

describe('PayModal', () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

  it('blocks overpayment client-side', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    wrap(<PayModal target={{ kind: 'rent', id: 's1', outstanding: 1000, title: 'Rent' }} onClose={() => {}} />);
    const amount = screen.getByLabelText('Amount (₹)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '1500');
    fireEvent.click(screen.getByRole('button', { name: 'Pay securely' }));
    expect(await screen.findByText(/Cannot exceed outstanding/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('sends an Idempotency-Key and shows the sandbox reference', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true, data: { amount: 1000, provider_ref: 'sbx_pay_abc', replayed: false } }), { status: 201 }));
    wrap(<PayModal target={{ kind: 'rent', id: 's1', outstanding: 1000, title: 'Rent' }} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pay securely' }));
    expect(await screen.findByText('sbx_pay_abc')).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/payments\/rent$/);
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toMatch(/^web-/);
    expect(JSON.parse(init.body as string)).toEqual({ scheduleId: 's1', amount: 1000, method: 'upi' });
  });

  it('surfaces server errors safely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: false, error: { code: 'PAYMENT_DECLINED', message: 'Payment declined by the sandbox gateway (card_declined)' }, requestId: 'r1' }), { status: 402 }));
    wrap(<PayModal target={{ kind: 'deposit', id: 'd1', outstanding: 500, title: 'Deposit' }} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pay securely' }));
    await waitFor(() => expect(screen.getAllByText(/card_declined/).length).toBeGreaterThan(0));
  });
});

describe('api client & helpers', () => {
  it('converts error envelopes into ApiError with code and request id', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: false, error: { code: 'LEASE_OVERLAP', message: 'Overlap' }, requestId: 'abc' }), { status: 409 }));
    await expect(api.post('/leases/x/activate')).rejects.toMatchObject({ status: 409, code: 'LEASE_OVERLAP', requestId: 'abc' });
  });

  it('reports network failures clearly', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const err: any = await api.get('/listings').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('NETWORK_ERROR');
  });

  it('formats INR and labels; navigation is role-based', () => {
    expect(inr(3800000, { compact: true })).toBe('₹38.00 L');
    expect(inr(52000)).toBe('₹52,000');
    expect(label('partially_paid')).toBe('Partially Paid');
    expect(navFor('tenant').map((n) => n.href)).not.toContain('/users');
    expect(navFor('admin').map((n) => n.href)).toContain('/users');
    expect(navFor('prospect').map((n) => n.href)).not.toContain('/payments');
  });
});
