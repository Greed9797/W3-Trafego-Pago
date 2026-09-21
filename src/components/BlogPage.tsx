import { useEffect, useState } from 'react'
import logoW3 from '@/assets/logo-w3.svg'
import {
  BLOG_ARTICLES,
  BLOG_CATEGORIES,
  type BlogArticle,
} from '@/lib/blog'
import { updateDocumentMetadata } from '@/lib/seo'
import '@/styles/site-chrome.css'


const SITE_NAV = [
  { label: 'Metodologia', href: '/#metodologia' },
  { label: 'Resultados', href: '/#resultados' },
  { label: 'Cases', href: '/#cases' },
  { label: 'Blog', href: '/blog' },
  { label: 'Outros serviços', href: 'https://www.w3ecommerce.com.br/', external: true },
  { label: 'FAQ', href: '/#faq' },
] as const

type BlogPageProps = {
  pathname: string
}

function articleHref(slug: string) {
  return `/blog/${slug}`
}

function sectionId(heading: string) {
  return heading
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object')
}

function normalizeRemoteArticle(value: unknown): BlogArticle | null {
  if (!isRecord(value)) return null

  const slug = typeof value.slug === 'string' ? value.slug.trim() : ''
  const title = typeof value.title === 'string' ? value.title.trim() : ''
  const excerpt = typeof value.excerpt === 'string' ? value.excerpt.trim() : ''
  const category = typeof value.category === 'string' && BLOG_CATEGORIES.includes(value.category as (typeof BLOG_CATEGORIES)[number])
    ? value.category as BlogArticle['category']
    : 'Estratégia'
  const sections = Array.isArray(value.sections)
    ? value.sections.filter((section): section is BlogArticle['sections'][number] => {
        if (!isRecord(section) || typeof section.heading !== 'string' || !Array.isArray(section.paragraphs)) return false
        return section.paragraphs.every((paragraph) => typeof paragraph === 'string')
      })
    : []

  if (!slug || !title || !excerpt || sections.length === 0) return null

  return {
    slug,
    title,
    excerpt,
    category,
    date: typeof value.date === 'string' ? value.date : 'Atualizado recentemente',
    isoDate: typeof value.isoDate === 'string' ? value.isoDate : new Date().toISOString().slice(0, 10),
    readTime: typeof value.readTime === 'string' ? value.readTime : '5 min de leitura',
    image: typeof value.image === 'string' ? value.image : '',
    accent: typeof value.accent === 'string' ? value.accent : 'orange',
    sections,
  }
}

function mergeRemoteArticles(value: unknown) {
  const remoteArticles = isRecord(value) && Array.isArray(value.articles)
    ? value.articles.map(normalizeRemoteArticle).filter((article): article is BlogArticle => Boolean(article))
    : []
  const fallbackBySlug = new Map(BLOG_ARTICLES.map((article) => [article.slug, article]))
  const merged = new Map(BLOG_ARTICLES.map((article) => [article.slug, article]))

  for (const remoteArticle of remoteArticles) {
    const fallback = fallbackBySlug.get(remoteArticle.slug)
    merged.set(remoteArticle.slug, {
      ...fallback,
      ...remoteArticle,
      image: remoteArticle.image || fallback?.image || '',
    })
  }

  return [...merged.values()].sort((left, right) => right.isoDate.localeCompare(left.isoDate))
}

function useBlogArticles() {
  const [articles, setArticles] = useState<BlogArticle[]>(BLOG_ARTICLES)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let active = true

    fetch('/api/blog', { headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : null)
      .then((payload: unknown) => {
        if (active) setArticles(mergeRemoteArticles(payload))
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoaded(true)
      })

    return () => {
      active = false
    }
  }, [])

  return { articles, loaded }
}

function useHeaderScroll() {
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return

    const sentinel = document.createElement('div')
    sentinel.setAttribute('aria-hidden', 'true')
    sentinel.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:1px;pointer-events:none;'
    document.body.prepend(sentinel)

    const observer = new IntersectionObserver(
      (entries) => {
        setScrolled(!entries[0].isIntersecting)
      },
      { threshold: 0 },
    )
    observer.observe(sentinel)

    return () => {
      observer.disconnect()
      sentinel.remove()
    }
  }, [])

  return scrolled
}

function BlogHeader() {
  const scrolled = useHeaderScroll()

  return (
    <header className="site-header" data-scrolled={String(scrolled)}>
      <div className="header-inner">
        <a href="/" aria-label="W3 Tráfego Pago, início">
          <img src={logoW3} alt="W3 Tráfego Pago" width={195} height={26} decoding="async" />
        </a>
        <nav className="site-nav" aria-label="Navegação principal">
          {SITE_NAV.map((item) => (
            <a
              key={item.label}
              href={item.href}
              aria-current={item.href === '/blog' ? 'page' : undefined}
              {...('external' in item && item.external
                ? { target: '_blank', rel: 'noopener' }
                : {})}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <a className="btn btn-outline header-cta" href="/#diagnostico">
          Fale conosco
        </a>
      </div>
    </header>
  )
}

function BlogFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <img src={logoW3} alt="W3 Tráfego Pago" width={195} height={26} loading="lazy" decoding="async" />
        <p className="footer-copy">© 2026 W3 Tráfego Pago. Todos os direitos reservados.</p>
      </div>
    </footer>
  )
}


function splitCoverTitle(title: string): [string, string] {
  const colon = title.indexOf(':')
  if (colon > 8 && colon < title.length - 6) {
    return [title.slice(0, colon + 1), title.slice(colon + 1).trim()]
  }
  const words = title.split(' ')
  if (words.length < 4) return ['', title]
  const tailCount = words.length > 8 ? 4 : 3
  return [words.slice(0, -tailCount).join(' '), words.slice(-tailCount).join(' ')]
}

function coverMark(title: string) {
  return (title.split(/[\s:]+/)[0] || '').slice(0, 8).toUpperCase()
}

function CoverTitle({ title, as: Tag = 'h3' }: { title: string; as?: 'h1' | 'h3' }) {
  const [lead, tail] = splitCoverTitle(title)
  return (
    <Tag className="cover-title">
      {lead ? <span className="cover-lead">{lead}</span> : null}
      <span className="cover-ink">{tail}</span>
    </Tag>
  )
}

function ArticleCard({ article, tone = 'catalog' }: { article: BlogArticle; tone?: 'feature' | 'compact' | 'catalog' }) {
  return (
    <a
      className={`cover-card${tone === 'feature' ? ' is-feature' : ''}${tone === 'compact' ? ' is-compact' : ''}`}
      data-accent={article.accent || 'orange'}
      href={articleHref(article.slug)}
    >
      <div className="cover-poster" data-mark={coverMark(article.title)}>
        <p className="cover-cat">{article.category}</p>
        <CoverTitle title={article.title} />
      </div>
      <div className="cover-body">
        <p className="blog-card-excerpt">{article.excerpt}</p>
        <p className="blog-card-meta">
          <span>{article.date}</span>
          <span>{article.readTime}</span>
        </p>
        <span className="case-figure">Ler artigo →</span>
      </div>
    </a>
  )
}

function BlogHero({ articleCount }: { articleCount: number }) {
  return (
    <section className="hero" id="hero">
      <div className="container">
        <div className="hero-copy">
          <a className="hero-chip" href="#artigos">
            <span className="hero-chip-badge">{articleCount}</span>
            <span className="hero-chip-text">artigos publicados</span>
            <span className="hero-chip-rule" aria-hidden="true" />
            <span className="hero-chip-arrow" aria-hidden="true">→</span>
          </a>
          <h1>
            Decisões <span className="highlight">melhores</span> antes do clique.
          </h1>
          <p className="hero-sub">
            Estratégia, mídia e dados para quem quer transformar tráfego pago em uma operação previsível de crescimento.
          </p>
          <div className="hero-actions">
            <a className="btn btn-primary" href="#artigos">Explorar artigos</a>
            <a className="btn btn-outline" href="/#diagnostico">Fale conosco</a>
          </div>
        </div>
      </div>
    </section>
  )
}

function FeaturedArticles({ articles }: { articles: BlogArticle[] }) {
  const [lead, ...rest] = articles.slice(0, 3)
  if (!lead) return null

  return (
    <section className="blog-section" aria-labelledby="featured-heading">
      <div className="container">
        <div className="section-head">
          <h2 className="section-title" id="featured-heading">
            Ideias para fazer a verba trabalhar melhor.
          </h2>
          <p className="section-lead">
            Conteúdo direto ao ponto para decisões melhores antes, durante e depois da campanha.
          </p>
        </div>
        <div className="feature-grid">
          <ArticleCard article={lead} tone="feature" />
          <div className="feature-side">
            {rest.map((article) => (
              <ArticleCard key={article.slug} article={article} tone="compact" />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function ArticleCatalog({ articles }: { articles: BlogArticle[] }) {
  const [activeCategory, setActiveCategory] = useState<(typeof BLOG_CATEGORIES)[number]>('Todos')
  const visibleArticles = activeCategory === 'Todos'
    ? articles.slice(3)
    : articles.filter((article) => article.category === activeCategory)

  return (
    <section className="blog-section is-base" id="artigos" aria-labelledby="catalog-heading">
      <div className="container">
        <div className="section-head">
          <h2 className="section-title" id="catalog-heading">
            Todos os artigos e matérias
          </h2>
        </div>
        <div className="blog-filters" role="toolbar" aria-label="Filtrar artigos por assunto">
          {BLOG_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={activeCategory === category}
              className={activeCategory === category ? 'is-active' : undefined}
              onClick={() => setActiveCategory(category)}
            >
              {category}
            </button>
          ))}
        </div>
        <div className="case-grid">
          {visibleArticles.map((article) => (
            <ArticleCard key={article.slug} article={article} />
          ))}
        </div>
        {visibleArticles.length === 0 && (
          <p className="blog-empty">Estamos preparando novos conteúdos para essa categoria.</p>
        )}
      </div>
    </section>
  )
}

function BlogCta() {
  return (
    <section className="closing">
      <div className="container">
        <h2>Seu tráfego merece uma estratégia à altura.</h2>
        <p>
          Se você quer entender onde estão as melhores oportunidades, fale com a W3 e peça um diagnóstico da sua operação.
        </p>
        <a className="btn btn-primary" href="/#diagnostico">Fale conosco</a>
      </div>
    </section>
  )
}

function BlogIndex({ articles }: { articles: BlogArticle[] }) {
  return (
    <>
      <BlogHero articleCount={articles.length} />
      <FeaturedArticles articles={articles} />
      <ArticleCatalog articles={articles} />
      <BlogCta />
    </>
  )
}

function RelatedArticles({ article, articles }: { article: BlogArticle; articles: BlogArticle[] }) {
  const sameCategory = articles.filter((candidate) => candidate.category === article.category && candidate.slug !== article.slug)
  const related = [...sameCategory, ...articles.filter((candidate) => candidate.slug !== article.slug && candidate.category !== article.category)].slice(0, 3)

  if (related.length === 0) return null

  return (
    <section className="blog-section" aria-labelledby="related-heading">
      <div className="container">
        <div className="section-head">
          <h2 className="section-title" id="related-heading">Continue explorando</h2>
        </div>
        <div className="case-grid">
          {related.map((relatedArticle) => (
            <ArticleCard key={relatedArticle.slug} article={relatedArticle} />
          ))}
        </div>
      </div>
    </section>
  )
}

function ArticleView({ article, articles }: { article: BlogArticle; articles: BlogArticle[] }) {
  return (
    <>
      <article className="blog-article">
        <div className="container">
          <a className="back-link" href="/blog">← Voltar para o blog</a>
          <div className="article-poster" data-accent={article.accent || 'orange'} data-mark={coverMark(article.title)}>
            <p className="cover-cat">{article.category}</p>
            <CoverTitle title={article.title} as="h1" />
            <p className="article-kicker">
              <span>{article.date}</span>
              <span>{article.readTime}</span>
            </p>
          </div>
          <p className="article-excerpt">{article.excerpt}</p>
          <div className="article-body">
            {article.sections.map((section) => (
              <section key={section.heading} id={sectionId(section.heading)}>
                <h2>{section.heading}</h2>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {section.bullets && (
                  <ul>
                    {section.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
            <aside className="blog-insight">
              <h2>A melhor otimização é a que aproxima a mídia da decisão de negócio.</h2>
              <p>Conteúdo bom é o que vira decisão. Receba um diagnóstico da sua operação e descubra onde atacar primeiro.</p>
              <a className="btn btn-primary" href="/#diagnostico">Fale conosco</a>
            </aside>
          </div>
        </div>
      </article>
      <RelatedArticles article={article} articles={articles} />
      <BlogCta />
    </>
  )
}

function BlogNotFound() {
  return (
    <section className="hero">
      <div className="container">
        <div className="hero-copy">
          <h1>Esse artigo ainda não existe.</h1>
          <p className="hero-sub">
            Volte para o arquivo e encontre uma leitura sobre estratégia, mídia e crescimento.
          </p>
          <div className="hero-actions">
            <a className="btn btn-primary" href="/blog">Ver artigos</a>
          </div>
        </div>
      </div>
    </section>
  )
}

function BlogLoading() {
  return (
    <section className="hero">
      <div className="container">
        <div className="hero-copy">
          <p className="hero-sub">Carregando conteúdo editorial…</p>
        </div>
      </div>
    </section>
  )
}

export function BlogPage({ pathname }: BlogPageProps) {
  const { articles, loaded } = useBlogArticles()
  useEffect(() => {
    updateDocumentMetadata(pathname, articles)
  }, [articles, pathname])
  const slug = pathname.replace(/^\/blog\/?/, '').split('/')[0]
  const article = slug ? articles.find((candidate) => candidate.slug === slug) : undefined
  const waitingForRemoteArticle = Boolean(slug && !article && !loaded)

  return (
    <div className="site-shell">
      <BlogHeader />
      <main>
        {waitingForRemoteArticle ? <BlogLoading /> : slug && !article ? <BlogNotFound /> : article ? (
          <ArticleView article={article} articles={articles} />
        ) : (
          <BlogIndex articles={articles} />
        )}
      </main>
      <BlogFooter />
    </div>
  )
}
