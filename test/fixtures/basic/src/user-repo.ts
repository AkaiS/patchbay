import { Client } from "fake-db";

const db = new Client();

export async function listUsers() {
  return db.users.findMany();
}

export async function addUser(name: string) {
  return db.users.create({ name });
}
