import test from 'node:test';
import { playMany } from './support/sync-devices.mjs';

test('500 random histories end the same on both devices, part 2', () => playMany(2));
