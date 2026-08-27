from util import format_name


class UserService:
    def greet(self, name):
        return "Hello, " + format_name(name)
