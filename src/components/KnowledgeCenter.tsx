import { useState } from 'react';
import { ArrowUpRight, BookOpen, Download, Search } from 'lucide-react';
import references from '../../configs/references.json';
import review from '../../docs/research/review.md?raw';
import design from '../../docs/design/system.md?raw';
import { download } from '../lib/catalog';
import { Heading } from './ui';

export function KnowledgeCenter() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const categories = [...new Set(references.map(item => item.category))];
  const hits = references.filter(paper => (!category || category === paper.category) &&
    `${paper.title} ${paper.authors} ${paper.application} ${paper.identifier}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <Heading title="文献与知识" subtitle="技术选型依据与项目研究记录" actions={<><button className="secondary" onClick={() => download('研究综述.md', review, 'text/markdown;charset=utf-8')}><Download size={15} />研究综述</button>
      <button className="secondary" onClick={() => download('视觉规范.md', design, 'text/markdown;charset=utf-8')}>视觉规范</button></>} />
    <section className="panel content-panel"><header><h2><BookOpen size={18} />参考文献</h2><div className="filter-row">
      <label className="search-field"><Search size={15} /><input aria-label="搜索文献" placeholder="搜索标题或作者" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <select value={category} aria-label="文献方向" onChange={e => setCategory(e.target.value)}><option value="">全部方向</option>{categories.map(item => <option key={item}>{item}</option>)}</select>
    </div></header>
    {hits.map(paper => <article className="reference-row" key={paper.identifier}><div className="reference-meta"><b className="mono">{paper.year}</b><span>{paper.category}</span></div>
      <div><h3>{paper.title}</h3><p>{paper.authors} · {paper.identifier}</p><p>{paper.application}</p></div>
      <a target="_blank" rel="noopener noreferrer" href={paper.url} className="secondary square" aria-label={`打开 ${paper.title}`}><ArrowUpRight size={16} /></a></article>)}
    {!hits.length && <p className="notice">当前检索条件下没有文献。</p>}</section>
  </>;
}
