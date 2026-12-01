import type { Metadata } from 'next';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const r = await fetch(`${API}/api/public/matches/${slug}/snapshot`, { next: { revalidate: 15 } });
    if (!r.ok) return { title: 'Live match' };
    const d = (await r.json()) as { snapshot: { status: string; result: { text: string } | null; innings: { battingTeam: string; bowlingTeam: string; score: string; overs: string } | null } };
    const i = d.snapshot.innings;
    const title = i ? `${i.battingTeam} ${i.score} (${i.overs}) vs ${i.bowlingTeam}` : 'Live match';
    return { title, description: d.snapshot.result?.text ?? 'Follow ball-by-ball on CricCampus', openGraph: { title, description: d.snapshot.result?.text ?? 'Live on CricCampus' } };
  } catch {
    return { title: 'Live match' };
  }
}

export default function L({ children }: { children: React.ReactNode }) {
  return children;
}
