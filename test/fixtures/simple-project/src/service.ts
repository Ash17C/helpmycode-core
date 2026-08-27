import { formatName } from './util';

export class UserService {
  greet(name: string): string {
    return `Hello, ${formatName(name)}`;
  }
}
