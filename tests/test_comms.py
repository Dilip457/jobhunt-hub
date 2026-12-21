"""The Communications track: title rules, scoring nudges and the Cutshort source."""

import json

import export
import portal_scrapers
import run_source
from api_sources import (
    ROLE_SKILLS,
    ROLE_TOOLS,
    build_job,
    comms_fit_adjust,
    score_job,
    score_parts,
    title_relevant,
    title_tracks,
)
from roles import DEFAULT_PAUSED, ROLES


def test_comms_is_a_live_role():
    assert "comms" in ROLES
    assert "comms" not in DEFAULT_PAUSED


def test_comms_titles_are_kept():
    keep = [
        "Internal Communications Lead",
        "Internal Communications Specialist",
        "Senior Manager - Corporate Communications",
        "Corporate Communications Specialist",
        "External Communications Specialist",
        "Marketing & Communications Manager",
        "Marketing and Communications Lead",
        "Manager, People & Culture Communications",
        "Employee Communications Partner",
        "Senior Associate - MarComm",
        "Head of Internal Comms",
        "Public Relations Manager",
        "PR Manager",
        "Media Relations Specialist",
        "Corporate Affairs Manager",
        "Employer Branding Lead",
        "Employee Engagement Specialist",
        "Communications Manager, Engineering",
    ]
    for title in keep:
        assert title_tracks(title) == frozenset({"comms"}), title
        assert title_relevant("comms", title, resolve_overlap=True), title


def test_other_communication_families_are_dropped():
    drop = [
        "Communications Engineer",
        "RF Communication Engineer",
        "Unified Communications Architect",
        "Telecom Communications Specialist",
        "Communication Skills Trainer",
        "Business English Communication Trainer",
        "Communication Designer",
        "Customer Communications Management Developer",
        "Medical Communications Manager",
        "Communications Intern",
        "Customer Support Executive",
        "Sales Manager",
        "Marketing Manager",
        "Content Writer",
        "VM Brakes Diagnostic Communication SW [Indian OEM]",
        "Manager, Technical Consulting, Revenue Cloud/Comms Cloud",
        "Technical Writer, Critical Incident Communications",
        "Vehicle Communication Software Lead",
    ]
    for title in drop:
        assert not title_relevant("comms", title, resolve_overlap=True), title


def test_comms_titles_do_not_leak_into_other_tracks():
    for role in ("genai", "data", "uiux", "ba", "sde"):
        assert not title_relevant(role, "Internal Communications Lead", resolve_overlap=True), role
    # A BA title stays BA even when it names communications.
    assert title_tracks("Business Analyst - Communications") == frozenset({"ba"})


def test_tools_are_a_subset_of_skills():
    assert set(ROLE_TOOLS["comms"]) <= set(ROLE_SKILLS["comms"])


def test_band_product_company_and_work_mode_order_the_list():
    snippet = "6-10 years in internal communications, town halls, newsletters, SharePoint."
    product_hybrid = score_job("comms", "Internal Communications Lead", snippet, "Swiggy", "Bangalore (Hybrid)")
    services = score_job("comms", "Internal Communications Lead", snippet, "Infosys", "Bangalore")
    junior = score_job("comms", "Junior Communications Executive", "0-1 years", "Swiggy", "Bangalore")
    assert product_hybrid > services > junior
    assert comms_fit_adjust("Accenture", "Bengaluru", "") < 0
    assert comms_fit_adjust("Razorpay", "Remote", "") > 0
    assert comms_fit_adjust("Razorpay", "Bengaluru", "") == 0


def test_score_parts_include_experience():
    parts = score_parts("comms", "Corporate Communications Manager", "5-8 years. Canva, SharePoint, press releases.")
    assert set(parts) == {"role", "skill", "tool", "experience"}
    assert parts["experience"] == 100.0
    assert score_parts("comms", "Communications Trainee", "")["experience"] == 0.0


def test_vendor_export_applies_the_same_nudges():
    base = 60.0
    product = export.priority_score("comms", "Internal Communications Manager", base, 5, 9, "Zepto", "Remote", "")
    services = export.priority_score("comms", "Internal Communications Manager", base, 5, 9, "Wipro", "Pune", "")
    product_onsite = export.priority_score("comms", "Internal Communications Manager", base, 5, 9, "Zepto", "Pune", "")
    director = export.priority_score("comms", "Director, Corporate Communications", base, 12, 18, "Zepto", "Mumbai", "")
    assert product > product_onsite > services
    assert product_onsite > base  # 5-9 years sits inside the 4-10 band
    assert director < base
    # Other roles are unchanged by the new arguments.
    assert export.priority_score("genai", "AI Engineer", base, None, None, "Wipro", "Pune", "") == base


def test_vendor_scoring_patch_is_registered():
    assert "comms" in run_source.ROLE_RESUME_PROFILES
    assert "comms" in run_source.ROLE_COMPANY_TITLE_KEYWORDS
    # Public repo: the resume profile carries no personal details.
    text = json.dumps(run_source.COMMS_RESUME_PROFILE).lower()
    for private in ("@", "+91", "aditya", "parashar", "kpmg", "ey gds"):
        assert private not in text


def _cutshort_page(jobs):
    data = {
        "props": {"pageProps": {"dehydratedState": {"queries": [
            {"state": {"data": {"data": {"pageData": {"jobs": jobs, "liveJobCount": len(jobs)}}}}},
        ]}}},
    }
    return f'<html><script id="__NEXT_DATA__" type="application/json">{json.dumps(data)}</script></html>'


def test_cutshort_listings_become_jobs():
    page = _cutshort_page([
        {
            "_id": "6b0d1515aaaaaaaaaaaaaaaa",
            "headline": "Internal Communications Manager",
            "publicUrl": "https://cutshort.io/job/Internal-Communications-Manager-Acme-abc123",
            "locations": ["Bengaluru (Bangalore)"],
            "remoteType": "hybrid",
            "expRange": {"min": 5, "max": 9},
            "companyDetails": {"name": "Acme Product Labs"},
            "sanitizedComment": "<p>Own town halls, newsletters and leadership messaging.</p>",
            "allSkills": ["Internal communications", "Canva"],
            "jobFactSummary": {"postedDate": "2026-12-18T07:52:05.435Z"},
        },
        {
            "_id": "6b0d1515bbbbbbbbbbbbbbbb",
            "headline": "Customer Support Executive",
            "publicUrl": "https://cutshort.io/job/Customer-Support-Executive-x",
            "locations": ["Mumbai"],
            "remoteType": "remote_not_okay",
            "companyDetails": {"name": "Other"},
        },
    ])
    jobs = portal_scrapers._cutshort_jobs("comms", page)
    assert [job["title"] for job in jobs] == ["Internal Communications Manager"]
    job = jobs[0]
    assert job["source"] == "Cutshort"
    assert job["company"] == "Acme Product Labs"
    assert job["posted_date"] == "2026-12-18"
    assert (job["experience_min"], job["experience_max"], job["experience_source"]) == (5, 9, "board")
    assert job["url"].startswith("https://cutshort.io/job/")


def test_cutshort_falls_back_to_the_object_id_date():
    assert portal_scrapers._objectid_date("6b0d1515aaaaaaaaaaaaaaaa") == "2026-11-30"
    assert portal_scrapers._objectid_date("not-an-id") is None


def test_cutshort_only_runs_for_comms():
    assert portal_scrapers.fetch_cutshort("sde", {}, 21) == []
    assert portal_scrapers._cutshort_jobs("comms", "<html>no data</html>") == []
