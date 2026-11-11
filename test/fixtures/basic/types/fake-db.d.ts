declare module "fake-db" {
  export class Client {
    users: {
      findMany(): Promise<{ name: string }[]>;
      create(data: { name: string }): Promise<{ name: string }>;
    };
  }
}
