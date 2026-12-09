import pytest

from app.idempotency import clear_idempotency_store


@pytest.fixture(autouse=True)
def reset_idempotency_store_between_tests():
    clear_idempotency_store()
    yield
    clear_idempotency_store()
