import importlib


def load_plugin(name):
    return importlib.import_module(name)


def run_code(code):
    return eval(code)
