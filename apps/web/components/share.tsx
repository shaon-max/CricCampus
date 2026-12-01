'use client';
import { Copy, Download, Facebook, MessageCircle, QrCode, Share2 } from 'lucide-react';
import { useState, type RefObject } from 'react';
import { api } from '@/lib/api';
import { useToast } from '@/lib/toast';
import { Button, Modal } from './ui';

export function useShareUrl(path: string) {
  return typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
}

export function QrImage({ url, size = 200 }: { url: string; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/api/qr?url=${encodeURIComponent(url)}`} alt="QR code" width={size} height={size} className="rounded-xl bg-white p-2" />;
}

/** Link copy, native share, WhatsApp/Facebook, QR and downloadable image card. */
export function ShareBar({ path, text, cardRef, matchSlug, fileName = 'criccampus' }: { path: string; text: string; cardRef?: RefObject<HTMLElement | null>; matchSlug?: string; fileName?: string }) {
  const url = useShareUrl(path);
  const toast = useToast();
  const [qr, setQr] = useState(false);
  const log = (channel: string) => matchSlug && api(`/public/matches/${matchSlug}/share`, { method: 'POST', body: { channel } }).catch(() => undefined);
  const copy = async (value: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(msg);
    } catch {
      toast('Copy failed — select and copy manually', 'err');
    }
  };
  const native = async () => {
    if (navigator.share) {
      await navigator.share({ title: 'CricCampus', text, url }).catch(() => undefined);
      log('OTHER');
    } else copy(url, 'Link copied');
  };
  const download = async () => {
    if (!cardRef?.current) return;
    const { toPng } = await import('html-to-image');
    try {
      const dataUrl = await toPng(cardRef.current, { pixelRatio: 2, cacheBust: true });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${fileName}.png`;
      a.click();
      log('IMAGE_CARD');
    } catch {
      toast('Could not generate image', 'err');
    }
  };
  return (
    <div className="no-print flex flex-wrap gap-2">
      <Button variant="secondary" size="sm" onClick={native}><Share2 className="h-4 w-4" /> Share</Button>
      <Button variant="secondary" size="sm" onClick={() => { copy(url, 'Link copied'); log('LINK'); }}><Copy className="h-4 w-4" /> Link</Button>
      <a className="inline-flex items-center gap-1 rounded-xl bg-surface-2 px-3 py-1.5 text-xs font-semibold" onClick={() => log('WHATSAPP')} href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" /> WhatsApp</a>
      <a className="inline-flex items-center gap-1 rounded-xl bg-surface-2 px-3 py-1.5 text-xs font-semibold" onClick={() => log('FACEBOOK')} href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer"><Facebook className="h-4 w-4" /> Facebook</a>
      <Button variant="secondary" size="sm" onClick={() => { setQr(true); log('QR'); }}><QrCode className="h-4 w-4" /> QR</Button>
      <Button variant="secondary" size="sm" onClick={() => copy(`${text}\n${url}`, 'Summary copied')}><Copy className="h-4 w-4" /> Summary</Button>
      {cardRef && <Button variant="secondary" size="sm" onClick={download}><Download className="h-4 w-4" /> Image</Button>}
      <Modal open={qr} onClose={() => setQr(false)} title="Scan to open">
        <div className="flex flex-col items-center gap-3">
          <QrImage url={url} size={240} />
          <p className="break-all text-center text-xs text-muted">{url}</p>
        </div>
      </Modal>
    </div>
  );
}
