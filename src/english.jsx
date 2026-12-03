// Trang tiếng Anh (/en/...): chỉ hiện bản dịch đã được admin duyệt và còn khớp bản gốc tiếng Việt hiện tại.
//   /en                                   danh sách bản tiếng Anh
//   /en/bai-viet                          như trên, chỉ bài viết
//   /en/bai-viet/<slug>                   bài viết
//   /en/co-phieu/<MÃ>                     bài đọc chính của mã (gắn bản Full Research hiện hành)
//   /en/co-phieu/<MÃ>/chuyen-de/<id>      bài đọc chuyên đề
// Trang chưa có bản dịch: thông báo "chưa có bản tiếng Anh" và link sang bản tiếng Việt.
// Số liệu có cấu trúc (định giá, điểm, rủi ro) KHÔNG dịch và không chép lại: luôn dẫn về trang tiếng Việt.
import React, { useEffect, useMemo } from 'react'
import { NarrativeBody, narrativeSections } from './narrative.jsx'
import { parseNarrative } from '../supabase/functions/_shared/narrative.js'
import { authorName, stripCssJunk, noOrphan } from './articles.jsx'
import { useTr, viPathFor, dateEn } from './i18n.js'
import './articles.css'
import './english.css'

const enArticle = slug => `/en/bai-viet/${slug}`
const enStock = (t, ex) => `/en/co-phieu/${encodeURIComponent(t)}${ex && ex !== 'HOSE' ? `?san=${ex}` : ''}`
const enNote = (t, ex, id) => `/en/co-phieu/${encodeURIComponent(t)}/chuyen-de/${id}${ex && ex !== 'HOSE' ? `?san=${ex}` : ''}`

function useHtmlLang() {
  useEffect(() => {
    const el = document.documentElement
    const prev = el.lang
    el.lang = 'en'
    return () => { el.lang = prev || 'vi' }
  }, [])
}

function Loading() { return <div className="rl-skeleton"><div /><div /><div /></div> }

// Thông báo song ngữ khi chưa có bản tiếng Anh (hoặc bản tiếng Anh đang chờ cập nhật theo bản gốc mới).
export function NoEnglish({ viPath, reason, title }) {
  return <section className="en-missing" lang="en">
    <p className="en-missing-kicker">English version</p>
    <h1>{reason === 'outdated' ? 'The English version is being updated' : 'No English version yet'}</h1>
    {title && <p className="en-missing-title" lang="vi">{title}</p>}
    <p>{reason === 'outdated'
      ? 'The Vietnamese original was revised after it was translated, so the old English text is hidden until a reviewed update is published.'
      : 'This page is currently available in Vietnamese only.'}</p>
    <p lang="vi" className="en-missing-vi">{reason === 'outdated' ? 'Bản tiếng Anh đang được cập nhật theo bản gốc mới.' : 'Chưa có bản tiếng Anh cho trang này.'}</p>
    <p className="en-missing-actions"><a className="en-btn" href={viPath}>Read the Vietnamese original · Đọc bản tiếng Việt →</a> <a href="/en">All English pages</a></p>
  </section>
}

function TranslationNote({ viPath, publishedAt, children }) {
  return <aside className="en-note" role="note">
    <b>English translation of the Vietnamese original.</b> The Vietnamese text is authoritative; if anything differs, the Vietnamese version prevails.
    {publishedAt && <> Translation published {dateEn(publishedAt)}.</>} {children} <a href={viPath} lang="vi">Đọc bản tiếng Việt →</a>
  </aside>
}

function Shell({ TopBar, Footer, children, reader = false }) {
  return <div className={`rl ${reader ? 'rl-reader' : 'ar'} en-page`} lang="en">
    <TopBar lang="en" />
    {reader ? children : <main className="ar-main">{children}</main>}
    <Footer lang="en" />
  </div>
}

/* ---------- Danh sách ---------- */

function EnHome({ only }) {
  const r = useTr({ action: 'list' }, [])
  useEffect(() => { document.title = 'English · InvStock Tracker' }, [])
  const items = (r.data?.items || []).filter(i => !only || i.type === only)
  return <section className="en-home">
    <header className="en-home-head">
      <p className="en-missing-kicker">InvStock Tracker · English</p>
      <h1>{only === 'article' ? 'Articles in English' : 'Research and articles in English'}</h1>
      <p>Selected Vietnamese stock research readings and articles, translated and reviewed one by one. Vietnamese is the original language of this library:
        figures, valuations and scorecards live on the Vietnamese pages and are not duplicated here.</p>
      <p lang="vi" className="en-missing-vi">Bản tiếng Anh của một số bài đã duyệt. Bản tiếng Việt là bản gốc. <a href={only === 'article' ? '/bai-viet' : '/'}>Về trang tiếng Việt →</a></p>
    </header>
    {r.loading && <Loading />}
    {r.error && <div className="rl-empty bad">Could not load the list ({r.error}).</div>}
    {!r.loading && !r.error && !items.length && <div className="rl-empty">No English pages have been published yet.</div>}
    <div className="en-list">{items.map(i => <a key={i.path} className="en-card" href={`/en${i.path}`}>
      <span className="en-card-kind">{i.type === 'article' ? 'Article' : i.kind === 'record' ? `Research reading · ${i.ticker}` : `Deep dive · ${i.ticker}`}</span>
      <b>{noOrphan(i.title)}</b>
      {i.excerpt && <span className="en-card-excerpt">{i.excerpt}</span>}
      <small>{i.type === 'article' ? dateEn(i.written_at || i.published_at) : i.cutoff ? `Data to ${dateEn(i.cutoff)}` : dateEn(i.published_at)}</small>
    </a>)}</div>
  </section>
}

/* ---------- Bài viết ---------- */

function EnArticle({ slug }) {
  const r = useTr({ action: 'get', type: 'article', slug }, [slug])
  const viPath = `/bai-viet/${slug}`
  const a = r.data?.source, t = r.data?.translation
  useEffect(() => { if (t) document.title = `${t.title} · InvStock Tracker` }, [t])
  const body = useMemo(() => {
    if (!t) return ''
    const md = stripCssJunk(t.body_md)
    if (!a?.cover_image) return md
    const first = md.trimStart().split('\n')[0]
    return first.includes(a.cover_image) ? md.trimStart().split('\n').slice(1).join('\n') : md
  }, [t, a])
  const sections = useMemo(() => narrativeSections(body), [body])
  if (r.loading) return <div className="ar-article"><Loading /></div>
  if (r.error === 'not_found') return <NoEnglish viPath={viPath} />
  if (r.error) return <div className="rl-empty bad">Could not load this page ({r.error}).</div>
  if (!r.data.available) return <NoEnglish viPath={viPath} reason={r.data.reason} title={a?.title} />
  const toc = sections.length >= 3
  return <>
    <header className={`ar-pagehead${toc ? ' with-toc' : ''}`}>
      <div className="ar-pagehead-inner">
        <nav className="ar-crumbs"><a href="/en">English</a><span>›</span><a href="/en/bai-viet">Articles</a></nav>
        <h1>{noOrphan(t.title)}</h1>
        {t.excerpt && <p className="ar-lead">{t.excerpt}</p>}
        <div className="ar-byline"><b>{authorName(a.author)}</b><div className="ar-meta">{a.written_at && <time dateTime={a.written_at}>{dateEn(a.written_at)}</time>}</div></div>
      </div>
    </header>
    <div className={`ar-article${toc ? ' with-toc' : ''}`}>
      {toc && <nav className="ar-toc" aria-label="Contents"><b>Contents</b>{sections.map(s => <a key={s.id} href={`#${s.id}`} className={`l${s.level}`}>{s.title}</a>)}</nav>}
      <article className="ar-body">
        <TranslationNote viPath={viPath} publishedAt={t.published_at} />
        {a.cover_image && <figure className="ar-hero-img"><img src={a.cover_image} alt={a.cover_alt || ''} /></figure>}
        <NarrativeBody text={body} />
        {a.tickers?.length > 0 && <div className="ar-foot-tags">{a.tickers.map(x => <a key={x} className="ar-ticker" href={enStock(x)}>{x}</a>)}</div>}
      </article>
    </div>
  </>
}

/* ---------- Bài đọc ---------- */

function EnNarrative({ pack, viPath, kicker, dataHref, SectionNav }) {
  const n = pack.source, t = pack.translation
  const parsed = useMemo(() => parseNarrative(t.body_md), [t.body_md])
  const sections = useMemo(() => narrativeSections(parsed.body), [parsed])
  useEffect(() => { document.title = `${parsed.title || t.title} · InvStock Tracker` }, [parsed, t])
  return <main className="rl-main">
    <div className="rl-layout rl-nv-layout">
      {SectionNav && <SectionNav sections={sections} active={sections[0]?.id} label="Contents" />}
      <article className="rl-nv" lang="en">
        <header className="rl-nv-head">
          <div className="rl-nv-kicker">{kicker}</div>
          <h1 className="rl-nv-title">{parsed.title || t.title}</h1>
          {parsed.subtitle && <p className="rl-nv-sub">{parsed.subtitle}</p>}
          <div className="rl-nv-meta">
            {n.cutoff && <span>Data to <b>{dateEn(n.cutoff)}</b></span>}
            <span>Vietnamese original published <b>{dateEn(n.published_at)}</b></span>
            {n.visibility === 'members' && <span>Members only</span>}
          </div>
          <TranslationNote viPath={viPath} publishedAt={t.published_at}>
            Figures are those of the research record this reading was written for. Live data, valuation and scorecard are on the <a href={dataHref} lang="vi">Vietnamese profile</a> and are not duplicated here.
          </TranslationNote>
          {parsed.lead && <aside className="rl-nv-lead"><b>Editor's note.</b> {parsed.lead}</aside>}
        </header>
        <NarrativeBody text={parsed.body} />
      </article>
    </div>
  </main>
}

function EnStock({ ticker, exchange, SectionNav }) {
  const r = useTr({ action: 'ticker', ticker, exchange }, [ticker, exchange])
  const qs = exchange !== 'HOSE' ? `?san=${exchange}` : ''
  const viPath = `/co-phieu/${encodeURIComponent(ticker)}${qs}`
  if (r.loading) return <main className="rl-main"><Loading /></main>
  if (r.error) return <main className="rl-main"><div className="rl-empty bad">Could not load this page ({r.error}).</div></main>
  const main = r.data.main
  const notes = (r.data.notes || []).filter(x => x.available)
  const others = notes.length > 0 && <nav className="en-more"><b>Deep dives in English</b>{notes.map(x =>
    <a key={x.source.narrative_id} href={enNote(ticker, exchange, x.source.note_version_id)}>{x.translation.title}</a>)}</nav>
  if (!main?.available) return <main className="rl-main"><NoEnglish viPath={viPath} reason={main?.reason} title={main?.source?.title} />{others}</main>
  return <>
    <EnNarrative pack={main} viPath={viPath} kicker={`Research reading · ${ticker}`} dataHref={`/co-phieu/${encodeURIComponent(ticker)}/du-lieu${qs}`} SectionNav={SectionNav} />
    {others && <main className="rl-main">{others}</main>}
  </>
}

function EnNote({ ticker, exchange, id, SectionNav }) {
  const list = useTr({ action: 'ticker', ticker, exchange }, [ticker, exchange])
  const item = (list.data?.notes || []).find(x => x.source.note_version_id === id)
  const full = useTr(item?.available ? { action: 'get', type: 'narrative', id: item.source.narrative_id } : null, [item?.source?.narrative_id, item?.available])
  const qs = exchange !== 'HOSE' ? `?san=${exchange}` : ''
  const viPath = `/co-phieu/${encodeURIComponent(ticker)}/chuyen-de/${id}${qs}`
  if (list.loading || full.loading) return <main className="rl-main"><Loading /></main>
  if (list.error) return <main className="rl-main"><div className="rl-empty bad">Could not load this page ({list.error}).</div></main>
  if (!item || !item.available || !full.data?.available) return <main className="rl-main"><NoEnglish viPath={viPath} reason={item?.reason || full.data?.reason} title={item?.source?.title} /></main>
  return <EnNarrative pack={full.data} viPath={viPath} kicker={`Deep dive · ${ticker}`} dataHref={`/co-phieu/${encodeURIComponent(ticker)}/du-lieu${qs}`} SectionNav={SectionNav} />
}

export default function EnglishRoutes({ path, search, TopBar, Footer, SectionNav }) {
  useHtmlLang()
  const p = path.slice(1)
  const exchange = (new URLSearchParams(search).get('san') || 'HOSE').toUpperCase()
  if (p[0] === 'co-phieu' && p[1]) {
    const ticker = decodeURIComponent(p[1]).toUpperCase()
    const id = p[2] === 'chuyen-de' && /^[0-9a-f-]{36}$/i.test(p[3] || '') ? p[3].toLowerCase() : ''
    return <Shell TopBar={TopBar} Footer={Footer} reader>
      {id ? <EnNote key={id} ticker={ticker} exchange={exchange} id={id} SectionNav={SectionNav} />
        : <EnStock key={ticker} ticker={ticker} exchange={exchange} SectionNav={SectionNav} />}
    </Shell>
  }
  if (p[0] === 'bai-viet' && p[1]) return <Shell TopBar={TopBar} Footer={Footer}><EnArticle key={p[1]} slug={p[1].toLowerCase()} /></Shell>
  if (!p.length || p[0] === 'bai-viet') return <Shell TopBar={TopBar} Footer={Footer}><EnHome only={p[0] === 'bai-viet' ? 'article' : ''} /></Shell>
  return <Shell TopBar={TopBar} Footer={Footer}><NoEnglish viPath={viPathFor(window.location.pathname + window.location.search)} /></Shell>
}

export { enArticle, enStock, enNote }
