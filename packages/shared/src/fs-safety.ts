import path from 'node:path';
import { SecurityError } from './errors.js';

export function isPathInside(root: string, candidate: string): boolean {
  const rootResolved = path.resolve(root);
  const target = path.resolve(rootResolved, candidate);
  const relative = path.relative(rootResolved, target);
  if (relative === '') return true;
  if (path.isAbsolute(relative)) return false;
  return relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

export function resolveWithin(root: string, candidate: string): string {
  const rootResolved = path.resolve(root);
  const target = path.resolve(rootResolved, candidate);
  if (!isPathInside(rootResolved, target)) {
    throw new SecurityError(`Path "${candidate}" escapes project root "${rootResolved}"`);
  }
  return target;
}

export function toPosixRelative(root: string, file: string): string {
  return path.relative(path.resolve(root), path.resolve(file)).split(path.sep).join('/');
}
