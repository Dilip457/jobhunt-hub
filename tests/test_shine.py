"""Shine result cards: the current layout (h2 title, icon-labelled meta items)."""

import portal_scrapers

CARD = """
<article itemprop="itemListElement">
  <meta itemprop="url" content="https://www.shine.com/jobs/lead-internal-communications/acme/20151203"/>
  <div><span class="result-card_company__V6mN_">Acme Labs</span>
       <span class="result-card_posted__i_x9C">2 days ago</span></div>
  <h2 class="result-card_role__tUHBe" itemprop="name"><a href="/jobs/x">Lead Internal Communications</a></h2>
  <div class="result-card_meta__tTsve">
    <span class="result-card_meta-item__3ge8b"><svg><use href="#result-card-icon-briefcase"></use></svg>
      <span class="result-card_meta-text__0KwLr">5 to 9 Yrs</span></span>
    <span class="result-card_meta-item__3ge8b"><svg><use href="#result-card-icon-rupee"></use></svg>
      <span class="result-card_meta-text__0KwLr">Not Disclosed</span></span>
    <span class="result-card_meta-item__3ge8b"><svg><use href="#result-card-icon-pin"></use></svg>
      <span class="result-card_meta-text__0KwLr">Bangalore</span></span>
  </div>
</article>
"""


class _Response:
    status_code = 200
    text = f"<html><body>{CARD}</body></html>"


class _Session:
    def get(self, url, timeout=None):
        return _Response()


def test_shine_reads_the_current_card_layout(monkeypatch):
    monkeypatch.setattr(portal_scrapers, "_session", lambda: _Session())
    monkeypatch.setattr(portal_scrapers.time, "sleep", lambda seconds: None)
    monkeypatch.setattr(portal_scrapers, "_queries", lambda role, limit=4: ["internal communications"])
    jobs = portal_scrapers.fetch_shine("comms", {"cities": ["Bangalore"]}, 21)
    assert jobs, "the h2 title card was skipped"
    job = jobs[0]
    assert job["title"] == "Lead Internal Communications"
    assert job["company"] == "Acme Labs"
    assert job["location"] == "Bangalore"
    assert (job["experience_min"], job["experience_max"], job["experience_source"]) == (5, 9, "board")
