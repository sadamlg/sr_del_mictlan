import { connection } from 'next/server';
import { SITE_URL } from '../lib/site-metadata.js';

export default async function sitemap() {
  await connection();

  if (process.env.ROBOTS_INDEXABLE !== 'true') return [];
  return [{
    url: `${SITE_URL}/`,
    changeFrequency: 'weekly',
    priority: 1,
  }];
}
