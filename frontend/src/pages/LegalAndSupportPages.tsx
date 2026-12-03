import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiRequest } from '../lib/api';

export function LegalPage() {
  const { slug } = useParams();
  const [page, setPage] = useState<{ title: string; content_markdown: string; updated_at: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiRequest<{ page: typeof page }>(`/public/pages/${slug}`)
      .then((r) => setPage(r.page))
      .catch(() => setPage(null))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) return <div className="max-w-4xl mx-auto px-4 py-12 h-64 bg-white border border-[#E7E2DA] rounded-md animate-pulse mt-6" />;
  if (!page) return <div className="max-w-4xl mx-auto px-4 py-12 text-center">Policy page not found.</div>;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
      <div className="bg-white border border-[#E7E2DA] rounded-md p-7 sm:p-10 space-y-4">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold">{page.title}</h1>
        <div className="text-xs text-[#78716C] border-b border-[#F0ECE4] pb-3">Last updated: {page.updated_at}</div>
        <div className="space-y-3 text-sm text-[#44403C] leading-relaxed whitespace-pre-line">
          {page.content_markdown.replace(/^#+ /gm, '')}
        </div>
      </div>
    </div>
  );
}

export function FaqPage() {
  const [faqs, setFaqs] = useState<Array<{ id: number; category: string; question: string; answer: string }>>([]);

  useEffect(() => {
    apiRequest<{ faqs: typeof faqs }>('/public/faqs').then((r) => setFaqs(r.faqs));
  }, []);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
      <h1 className="font-display text-3xl sm:text-4xl font-semibold mb-6">Frequently Asked Questions</h1>
      <div className="space-y-4">
        {faqs.map((f) => (
          <div key={f.id} className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <div className="text-[11px] uppercase tracking-wider text-[#9A3412] font-semibold mb-1">{f.category}</div>
            <h2 className="font-semibold text-base mb-1.5">{f.question}</h2>
            <p className="text-sm text-[#57534E]">{f.answer}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ContactAndSupportPage() {
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [sentMsg, setSentMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const res = await apiRequest<{ message?: string; ticketNumber?: string }>('/public/contact', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setSentMsg(res.ticketNumber ? `Ticket ${res.ticketNumber} logged.` : res.message || 'Message received.');
      setForm({ name: '', email: '', subject: '', message: '' });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to send message');
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 md:grid-cols-12 gap-8">
      <div className="md:col-span-5 space-y-4">
        <h1 className="font-display text-3xl font-semibold">Zariya Concierge &amp; Support</h1>
        <p className="text-sm text-[#57534E]">
          Need assistance with an order, multi-seller shipment, or boutique verification? Reach our team directly.
        </p>
        <div className="bg-white border border-[#E7E2DA] rounded-md p-4 text-xs space-y-2 text-[#44403C]">
          <div><strong>Customer Concierge:</strong> concierge@zariyamarketplace.in</div>
          <div><strong>Seller Desk:</strong> sellers@zariyamarketplace.in</div>
          <div><strong>Grievance Officer:</strong> grievance@zariyamarketplace.in</div>
          <div><strong>Office:</strong> Level 8, Residency Road, Bengaluru 560025</div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="md:col-span-7 bg-white border border-[#E7E2DA] rounded-md p-6 space-y-3 text-sm">
        <h2 className="font-semibold text-base">Send a Support Inquiry</h2>
        {sentMsg && <div className="p-3 bg-[#ECFCCB] text-[#3F6212] text-xs rounded">{sentMsg}</div>}
        {err && <div className="p-3 bg-[#FEF2F2] text-[#991B1B] text-xs rounded">{err}</div>}
        <input
          required
          placeholder="Your Name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className="w-full h-10 px-3 border border-[#E7E2DA] rounded"
        />
        <input
          type="email"
          required
          placeholder="Email Address"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          className="w-full h-10 px-3 border border-[#E7E2DA] rounded"
        />
        <input
          required
          minLength={4}
          placeholder="Subject"
          value={form.subject}
          onChange={(e) => setForm({ ...form, subject: e.target.value })}
          className="w-full h-10 px-3 border border-[#E7E2DA] rounded"
        />
        <textarea
          required
          minLength={10}
          rows={4}
          placeholder="Your message or order number..."
          value={form.message}
          onChange={(e) => setForm({ ...form, message: e.target.value })}
          className="w-full p-3 border border-[#E7E2DA] rounded"
        />
        <button type="submit" className="px-5 py-2.5 bg-[#1C1917] text-white text-xs font-semibold rounded hover:bg-[#9A3412]">
          Send Message
        </button>
      </form>
    </div>
  );
}
