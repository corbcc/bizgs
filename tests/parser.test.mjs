import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArticleName,
  extractDate,
  buildArticleMetadata,
  normalizeFileName,
  sha256Hex,
} from '../src/parser.ts';
import { InvalidArticleNameError, MissingDateError } from '../src/errors.ts';
