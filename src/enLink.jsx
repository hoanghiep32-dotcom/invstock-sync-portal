// Trên trang tiếng Việt: dòng nhỏ "Read in English" khi trang này đã có bản tiếng Anh được duyệt và còn khớp bản gốc.
import React from 'react'
import { EN, useEnIndex, enItemFor } from './i18n.js'
import './english.css'

export default function EnglishLink({ path }) {
  const idx = useEnIndex()
  const item = enItemFor(idx.data?.items, path)
  if (!item) return null
  return <a className="rl-en-link" href={`${EN}${item.path}`} hrefLang="en" lang="en">Read in English →</a>
}
