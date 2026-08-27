import { UserService } from './index';

export class AuthController {
  private service = new UserService();

  login(id: string): string {
    return this.service.getUser(id);
  }
}
