import Dexie, { type Table } from 'dexie';
import type { CardRecord, MediaRecord, ReviewRecord, SnapshotRecord, StudyRecord, TextRecord } from '../core/types';

export interface MetaRecord {
  key: string;
  value: unknown;
}

/**
 * Banco local (IndexedDB via Dexie).
 *
 * Migrações: cada mudança de esquema ganha um novo `this.version(n)`
 * com `.upgrade()` quando for preciso transformar dados existentes.
 * Nunca altere uma versão já publicada.
 */
export class MegaDB extends Dexie {
  cards!: Table<CardRecord, string>;
  reviews!: Table<ReviewRecord, string>;
  texts!: Table<TextRecord, string>;
  media!: Table<MediaRecord, string>;
  study!: Table<StudyRecord, string>;
  meta!: Table<MetaRecord, string>;
  snapshots!: Table<SnapshotRecord, string>;

  constructor(name = 'mega-english') {
    super(name);
    this.version(1).stores({
      cards: 'id, due, state, createdAt, updatedAt, textId, *tags',
      reviews: 'id, cardId, review',
      texts: 'id, createdAt, updatedAt, studiedAt',
      media: 'id',
      study: 'id, day, at',
      meta: 'key',
      snapshots: 'id, createdAt',
    });
    // Exemplo de migração futura:
    // this.version(2).stores({ cards: '..., level' }).upgrade(tx => tx.table('cards').toCollection().modify(c => { ... }));
  }
}

export const db = new MegaDB();
