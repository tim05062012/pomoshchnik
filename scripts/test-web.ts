import { cleanWebText, htmlToMarkdown, xmlToReadable } from '../src/main/tools/web'

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message)
}

const snippet = cleanWebText(
  '<b>Цена</b> &laquo;товара&raquo; &amp;quot;акция&amp;quot; &#8381; <script>alert(1)</script>'
)
assert(snippet === 'Цена «товара» "акция" ₽', `cleanWebText: ${snippet}`)
console.log('cleanWebText OK:', snippet)

const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Новости &amp; события</title>
  <item>
    <title>Первая &lt;новость&gt;</title>
    <link>https://example.com/1</link>
    <description>&lt;p&gt;Текст &lt;b&gt;описания&lt;/b&gt; &amp;mdash; подробности.&lt;/p&gt;</description>
    <pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate>
  </item>
</channel></rss>`
const feed = xmlToReadable(rss, 'fallback')
assert(feed.title === 'Новости & события', `rss title: ${feed.title}`)
assert(!/<[a-z/]/i.test(feed.content), `rss content has tags: ${feed.content}`)
assert(feed.content.includes('Первая <новость>'), `rss item title: ${feed.content}`)
assert(feed.content.includes('https://example.com/1'), `rss link: ${feed.content}`)
assert(feed.content.includes('Текст описания — подробности.'), `rss desc: ${feed.content}`)
console.log('rss OK:', feed.content.replace(/\n/g, ' | ').slice(0, 140))

const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Feed</title>
  <entry><title>Entry one</title><link href="https://example.com/a"/><summary>Hello &amp; bye</summary></entry>
</feed>`
const atomFeed = xmlToReadable(atom, 'fallback')
assert(atomFeed.content.includes('https://example.com/a'), `atom link: ${atomFeed.content}`)
assert(atomFeed.content.includes('Hello & bye'), `atom summary: ${atomFeed.content}`)
console.log('atom OK')

const article = htmlToMarkdown(
  `<html><head><title>Статья &amp; тест</title></head><body><article>
    <h1>Заголовок</h1>
    <p>Первый абзац с &laquo;кавычками&raquo; и <b>жирным</b>.</p>
    <figure><img src="https://example.com/pic.png"><figcaption>Подпись &amp; ещё</figcaption></figure>
    <div class="ad"><span>Реклама</span></div>
    <pre><code>&lt;div class="demo"&gt;hello&lt;/div&gt;</code></pre>
    <p>Ссылка: <a href="https://example.com/page">https://example.com/page</a></p>
  </article></body></html>`,
  'https://example.com/article'
)
assert(article.title === 'Статья & тест', `article title: ${article.title}`)
const withoutCode = article.content.replace(/```[\s\S]*?```/g, '')
assert(
  !/<\/?(div|span|figure|figcaption|b)\b/i.test(withoutCode),
  `article has raw tags: ${article.content}`
)
assert(article.content.includes('«кавычками»'), `article entities: ${article.content}`)
assert(article.content.includes('<div class="demo">hello</div>'), `code fence damaged: ${article.content}`)
console.log('htmlToMarkdown OK:', article.content.replace(/\n/g, ' | ').slice(0, 220))

console.log('WEB CLEAN TESTS OK')
