/**
 * Documents already generated for a domain.
 *
 * Generating a domain's Policy a second time leaves two Policies for the same
 * subject, each with its own reference, lifecycle and approval, and nothing
 * saying which one is in force. The generator therefore checks first and,
 * when a document of that type already exists, sends the user to the first
 * one (the one they are most likely to have reviewed and approved) unless
 * they confirm they want another.
 */

import { q } from '../db/index.js';

/**
 * For each requested document type, the first live (not retired) document of
 * that type for the domain: in the requested language when there is one,
 * otherwise in any language. Returns one entry per type that already exists.
 */
export function existingDocuments(domainKey, docTypes, language) {
  const out = [];
  for (const docType of docTypes) {
    const rows = q.all(
      `SELECT id, reference, title, status, version, language, translation_of, created_at
         FROM documents
        WHERE domain_key = ? AND doc_type = ? AND status != 'retired'
        ORDER BY created_at, reference`, domainKey, docType);
    if (!rows.length) continue;
    const first = rows.find((r) => r.language === language) || rows[0];
    out.push({
      docType,
      id: first.id,
      reference: first.reference,
      title: first.title,
      status: first.status,
      version: first.version,
      language: first.language,
      createdAt: first.created_at,
      // Language versions of one document count once.
      count: rows.filter((r) => !r.translation_of).length || rows.length
    });
  }
  return out;
}
