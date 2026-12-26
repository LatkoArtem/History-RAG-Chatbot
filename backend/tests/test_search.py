from check_search import check_search
from rag_bot import DEMO_PASSAGES


def test_search_on_the_demo_text(embeddings):
    places, _ = check_search(embeddings)
    assert len(places) == 24
    assert sum(place == 1 for _, place in places) >= 19
    assert all(place <= DEMO_PASSAGES for _, place in places), places
