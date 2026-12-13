import { connection } from 'next/server';
import { SITE_URL } from '../lib/site-metadata.js';

export default async function robots() {
  await connection();

  const isIndexable = process.env.ROBOTS_INDEXABLE === 'true';
  return {
    rules: {
      userAgent: '*',
      allow: '/',
    },
    ...(isIndexable ? { sitemap: `${SITE_URL}/sitemap.xml` } : {}),
  };
}
