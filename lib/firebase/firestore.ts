// Firestore client for the website.
// Shared Firebase project (`study-kit-8184c`) with the Chrome extension.
import { getFirestore, type Firestore } from "firebase/firestore";
import { getFirebaseApp } from "./config";

let _db: Firestore | null = null;
export function getDb(): Firestore {
  if (_db) return _db;
  _db = getFirestore(getFirebaseApp());
  return _db;
}
