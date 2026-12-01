'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { toBnDigits } from './format';

const en = {
  'nav.home': 'Home', 'nav.live': 'Live', 'nav.rankings': 'Rankings', 'nav.tournaments': 'Tournaments', 'nav.institutions': 'Institutions', 'nav.players': 'Players',
  'nav.national': 'National', 'nav.championship': 'Championship', 'nav.dashboard': 'Dashboard', 'nav.login': 'Log in', 'nav.register': 'Join free', 'nav.logout': 'Log out',
  'nav.myIdentity': 'My Cricket ID', 'nav.myAnalytics': 'My analytics', 'nav.myTeams': 'My teams', 'nav.compare': 'Compare players', 'nav.profile': 'Profile & privacy',
  'nav.notifications': 'Notifications', 'nav.admin': 'National admin', 'nav.achievements': 'Achievements', 'nav.rankingHistory': 'Ranking history', 'nav.myTournaments': 'My tournaments', 'nav.disputes': 'Reports & disputes',
  'nav.newMatch': 'New match', 'nav.methodology': 'Rating methodology',
  'tagline': 'Your Campus. Your Team. Your Cricket Legacy.',
  'tagline2': 'Connecting Campuses. Discovering Talent. Building Cricket Communities.',
  'hero.title': "Bangladesh's National Campus Cricket Ecosystem",
  'hero.sub': 'Ball-by-ball live scoring, verified player identities, transparent national rankings and complete Hall Fest & inter-university tournament management — built for campuses across Bangladesh.',
  'hero.cta': 'Create your Cricket ID', 'hero.cta2': 'Watch live matches',
  'common.viewAll': 'View all', 'common.save': 'Save', 'common.cancel': 'Cancel', 'common.loading': 'Loading…', 'common.search': 'Search', 'common.submit': 'Submit',
  'common.demo': 'Demo data', 'common.live': 'LIVE', 'common.upcoming': 'Upcoming', 'common.results': 'Results', 'common.share': 'Share', 'common.filters': 'Filters',
  'stats.players': 'Players', 'stats.institutions': 'Institutions', 'stats.teams': 'Teams', 'stats.matches': 'Matches', 'stats.live': 'Live now', 'stats.tournaments': 'Active tournaments',
  'match.target': 'Target', 'match.need': 'need', 'match.from': 'from', 'match.crr': 'CRR', 'match.rrr': 'RRR', 'match.partnership': 'Partnership', 'match.recent': 'Recent',
  'match.scorecard': 'Scorecard', 'match.commentary': 'Commentary', 'match.squads': 'Squads', 'match.info': 'Info', 'match.lastOver': 'Last over', 'match.batting': 'Batting', 'match.bowling': 'Bowling',
  'match.extras': 'Extras', 'match.total': 'Total', 'match.fow': 'Fall of wickets', 'match.yetToBat': 'Yet to bat', 'match.toss': 'Toss',
  'rank.overall': 'Overall', 'rank.batters': 'Batters', 'rank.bowlers': 'Bowlers', 'rank.allrounders': 'All-rounders',
  'lang': 'বাংলা',
};
type Key = keyof typeof en;
const bn: Partial<Record<Key, string>> = {
  'nav.home': 'হোম', 'nav.live': 'লাইভ', 'nav.rankings': 'র‍্যাংকিং', 'nav.tournaments': 'টুর্নামেন্ট', 'nav.institutions': 'প্রতিষ্ঠান', 'nav.players': 'খেলোয়াড়',
  'nav.national': 'জাতীয়', 'nav.championship': 'চ্যাম্পিয়নশিপ', 'nav.dashboard': 'ড্যাশবোর্ড', 'nav.login': 'লগ ইন', 'nav.register': 'বিনামূল্যে যোগ দিন', 'nav.logout': 'লগ আউট',
  'nav.myIdentity': 'আমার ক্রিকেট আইডি', 'nav.myAnalytics': 'আমার বিশ্লেষণ', 'nav.myTeams': 'আমার দল', 'nav.compare': 'খেলোয়াড় তুলনা', 'nav.profile': 'প্রোফাইল ও গোপনীয়তা',
  'nav.notifications': 'নোটিফিকেশন', 'nav.admin': 'জাতীয় অ্যাডমিন', 'nav.achievements': 'অর্জন', 'nav.rankingHistory': 'র‍্যাংকিং ইতিহাস', 'nav.myTournaments': 'আমার টুর্নামেন্ট', 'nav.disputes': 'রিপোর্ট ও অভিযোগ',
  'nav.newMatch': 'নতুন ম্যাচ', 'nav.methodology': 'রেটিং পদ্ধতি',
  'tagline': 'তোমার ক্যাম্পাস। তোমার দল। তোমার ক্রিকেট উত্তরাধিকার।',
  'tagline2': 'ক্যাম্পাসের সংযোগ। প্রতিভার সন্ধান। ক্রিকেট কমিউনিটি গঠন।',
  'hero.title': 'বাংলাদেশের জাতীয় ক্যাম্পাস ক্রিকেট ইকোসিস্টেম',
  'hero.sub': 'বল-বাই-বল লাইভ স্কোরিং, যাচাইকৃত খেলোয়াড় পরিচয়, স্বচ্ছ জাতীয় র‍্যাংকিং এবং হল ফেস্ট ও আন্তঃবিশ্ববিদ্যালয় টুর্নামেন্ট ব্যবস্থাপনা — বাংলাদেশের ক্যাম্পাসগুলোর জন্য।',
  'hero.cta': 'তোমার ক্রিকেট আইডি তৈরি করো', 'hero.cta2': 'লাইভ ম্যাচ দেখো',
  'common.viewAll': 'সব দেখুন', 'common.save': 'সংরক্ষণ', 'common.cancel': 'বাতিল', 'common.loading': 'লোড হচ্ছে…', 'common.search': 'খুঁজুন', 'common.submit': 'জমা দিন',
  'common.demo': 'ডেমো ডেটা', 'common.live': 'লাইভ', 'common.upcoming': 'আসন্ন', 'common.results': 'ফলাফল', 'common.share': 'শেয়ার', 'common.filters': 'ফিল্টার',
  'stats.players': 'খেলোয়াড়', 'stats.institutions': 'প্রতিষ্ঠান', 'stats.teams': 'দল', 'stats.matches': 'ম্যাচ', 'stats.live': 'এখন লাইভ', 'stats.tournaments': 'চলমান টুর্নামেন্ট',
  'match.target': 'লক্ষ্য', 'match.need': 'প্রয়োজন', 'match.from': 'বলে', 'match.crr': 'রান রেট', 'match.rrr': 'প্রয়োজনীয় রেট', 'match.partnership': 'জুটি', 'match.recent': 'সাম্প্রতিক',
  'match.scorecard': 'স্কোরকার্ড', 'match.commentary': 'ধারাভাষ্য', 'match.squads': 'স্কোয়াড', 'match.info': 'তথ্য', 'match.lastOver': 'শেষ ওভার', 'match.batting': 'ব্যাটিং', 'match.bowling': 'বোলিং',
  'match.extras': 'অতিরিক্ত', 'match.total': 'মোট', 'match.fow': 'উইকেট পতন', 'match.yetToBat': 'ব্যাট করেননি', 'match.toss': 'টস',
  'rank.overall': 'সামগ্রিক', 'rank.batters': 'ব্যাটার', 'rank.bowlers': 'বোলার', 'rank.allrounders': 'অলরাউন্ডার',
  'lang': 'English',
};

type Lang = 'en' | 'bn';
const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: Key) => string; num: (v: string | number) => string }>({ lang: 'en', setLang: () => undefined, t: (k) => en[k], num: (v) => String(v) });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');
  useEffect(() => {
    try {
      const saved = localStorage.getItem('cc_lang');
      if (saved === 'bn' || saved === 'en') setLangState(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem('cc_lang', l);
    } catch {
      /* ignore */
    }
  }, []);
  const t = useCallback((k: Key) => (lang === 'bn' ? bn[k] ?? en[k] : en[k]), [lang]);
  const num = useCallback((v: string | number) => (lang === 'bn' ? toBnDigits(String(v)) : String(v)), [lang]);
  return <Ctx.Provider value={{ lang, setLang, t, num }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
