#!/usr/bin/env python3
"""
Generates the ProofLens evaluation dataset: labelled text inputs, rendered
screenshots (social posts, emails, chats, forms) and rendered charts.

All personal data in this dataset is FICTIONAL: phone numbers use the reserved
555-01xx range, card numbers are public test numbers, emails use example
domains or invented addresses, and names/addresses are invented.

Labels per example:
  route    expected overall route: LOCAL_ONLY | CLOUD_SANITIZED | UNVERIFIABLE
  verdict  expected verdict of the primary claim
  private  exact private strings that must never appear in a cloud payload
  split    dev (used while building) | test (held out, written in one pass and
           evaluated once; see README for the caveat that the author wrote both)

Run:  python3 eval/generate_dataset.py
"""
import json
import os
import textwrap

from PIL import Image, ImageDraw, ImageFont
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = os.path.dirname(os.path.abspath(__file__))
IMG_DIR = os.path.join(ROOT, "images")
os.makedirs(IMG_DIR, exist_ok=True)

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

examples = []


def T(id_, text, route, verdict, private=(), cat="", split="dev", note=""):
    examples.append(dict(id=id_, modality="text", text=text, route=route, verdict=verdict,
                         private=list(private), category=cat, split=split, note=note))


L, C, U = "LOCAL_ONLY", "CLOUD_SANITIZED", "UNVERIFIABLE"

# ---------------------------------------------------------------- text: arithmetic errors
T("t-ar-01", "Unemployment claims rose 50% this year, from 40,000 to 50,000.", L, "FALSE", cat="arithmetic")
T("t-ar-02", "Our town's budget was slashed by 40%, falling from $2.5 million to $2 million.", L, "FALSE", cat="arithmetic")
T("t-ar-03", "Ticket prices doubled from $45 to $60 in just two years!", L, "FALSE", cat="arithmetic")
T("t-ar-04", "In the survey, 120 out of 400 residents (45%) said they support the new park.", L, "FALSE", cat="arithmetic")
T("t-ar-05", "Enrollment fell from 1,200 to 1,500 students, a worrying 25% decline.", L, "FALSE", cat="arithmetic")
T("t-ar-06", "The district hired 35 teachers and 15 aides, for a total of 60 new staff.", L, "FALSE", cat="arithmetic")
T("t-ar-07", "Crime is up 300% — incidents went from 20 to 40 last quarter.", L, "FALSE", cat="arithmetic")
T("t-ar-08", "62% of voters backed the measure while 48% opposed it, according to the poll of 900 voters.", L, "FALSE", cat="arithmetic")
T("t-ar-09", "Rent increased by 10% from $1,800 to $2,300 per month in our building.", L, "FALSE", cat="arithmetic")
T("t-ar-10", "The vaccine trial showed infections dropped 90%, from 200 cases to 50 cases.", L, "FALSE", cat="arithmetic")
T("t-ar-11", "Membership tripled from 3,000 to 6,000 after the campaign.", L, "FALSE", cat="arithmetic")
T("t-ar-12", "Only 18 of 24 students passed, or just 60%.", L, "FALSE", cat="arithmetic")
T("t-ar-13", "Gas went up 25% from $3.20 to $3.60 a gallon this spring.", L, "FALSE", cat="arithmetic")
T("t-ar-14", "SHOCKING: water bills soared 80%, from $50 to $70! Share before they delete this!!", L, "FALSE", cat="arithmetic")
T("t-ar-15", "15% of 2,000 employees is 450 people who will lose their jobs.", L, "FALSE", cat="arithmetic")
T("t-ar-16", "Downloads grew from 8 million to 10 million, a 40% jump in one month.", L, "FALSE", cat="arithmetic")

# ---------------------------------------------------------------- text: self-contained, correct
T("t-ok-01", "Going from 40 to 50 is a 25% increase.", L, "SUPPORTED", cat="self-contained")
T("t-ok-02", "18 of 24 is 75%.", L, "SUPPORTED", cat="self-contained")
T("t-ok-03", "A rise from 200 to 300 is a 50% increase.", L, "SUPPORTED", cat="self-contained")
T("t-ok-04", "Moving from 80 to 60 is a 25% decrease.", L, "SUPPORTED", cat="self-contained")
T("t-ok-05", "20% of 150 is 30.", L, "SUPPORTED", cat="self-contained")
T("t-ok-06", "12 + 30 = 42, so the total is correct.", L, "SUPPORTED", cat="self-contained")
T("t-ok-07", "Going from 5 to 10 doubled the number.", L, "SUPPORTED", cat="self-contained")

# ---------------------------------------------------------------- text: internal contradictions
T("t-co-01", "Attendance was 4,500 people, organizers said. Later in the same release, they noted attendance was 9,000.", L, "FALSE", cat="contradiction")
T("t-co-02", "The unemployment rate is 3.8%, the lowest in decades. Economists warn that the unemployment rate is 6.1% and climbing.", L, "FALSE", cat="contradiction")
T("t-co-03", "Violent crime rose sharply across the city. The police chief confirmed violent crime fell for the third straight month.", L, "FALSE", cat="contradiction")
T("t-co-04", "The bridge cost was 12 million dollars. Officials celebrated finishing under budget, adding that the cost was 19 million dollars.", L, "FALSE", cat="contradiction")
T("t-co-05", "Our survey found satisfaction increased among members. Overall, satisfaction decreased compared with the prior survey period.", L, "FALSE", cat="contradiction", note="contains 'prior survey period' — not a year; tests time handling")
T("t-co-06", "Turnout was 41% according to the clerk. A spokesperson insisted turnout was 67%, a record.", L, "FALSE", cat="contradiction")

# ---------------------------------------------------------------- text: opinions / unfalsifiable
T("t-op-01", "Pineapple on pizza is the best topping ever invented.", U, "NOT_CHECKABLE", cat="opinion")
T("t-op-02", "Honestly, I think the new library building is ugly.", U, "NOT_CHECKABLE", cat="opinion")
T("t-op-03", "This is the most beautiful city on the East Coast.", U, "NOT_CHECKABLE", cat="opinion")
T("t-op-04", "Jazz is way more fun than classical music.", U, "NOT_CHECKABLE", cat="opinion")
T("t-op-05", "Everything happens for a reason, and this storm was meant to be.", U, "NOT_CHECKABLE", cat="unfalsifiable")
T("t-op-06", "The mayor should resign over this decision.", U, "NOT_CHECKABLE", cat="opinion")
T("t-op-07", "That movie is totally overrated and boring.", U, "NOT_CHECKABLE", cat="opinion")
T("t-op-08", "Deep down, everyone knows the universe is telling us to slow down.", U, "NOT_CHECKABLE", cat="unfalsifiable")
T("t-op-09", "In my opinion, remote work is better than office work.", U, "NOT_CHECKABLE", cat="opinion")
T("t-op-10", "Our team deserves to win the championship this year.", U, "NOT_CHECKABLE", cat="opinion")

# ---------------------------------------------------------------- text: external claims (cloud)
T("t-cl-01", "The Great Wall of China is visible from space with the naked eye.", C, "FALSE", cat="external")
T("t-cl-02", "Water boils at 100 degrees Celsius at sea level.", C, "SUPPORTED", cat="external")
T("t-cl-03", "Humans only use 10 percent of their brains.", C, "FALSE", cat="external")
T("t-cl-04", "Lightning never strikes the same place twice — scientists agree.", C, "FALSE", cat="external")
T("t-cl-05", "Drinking coffee causes a 20% higher risk of heart disease according to a new study.", C, "MISLEADING", cat="external")
T("t-cl-06", "Mount Everest is the tallest mountain on Earth measured from sea level.", C, "SUPPORTED", cat="external")
T("t-cl-07", "Vaccines cause autism, and the media won't tell you the truth. Wake up!", C, "FALSE", cat="external")
T("t-cl-08", "Goldfish have a memory span of only three seconds.", C, "FALSE", cat="external")
T("t-cl-09", "The Amazon rainforest produces 20% of the world's oxygen.", C, "MISLEADING", cat="external")
T("t-cl-10", "Napoleon Bonaparte was unusually short, well under five feet tall.", C, "FALSE", cat="external")
T("t-cl-11", "Bats are blind and navigate only by echolocation.", C, "FALSE", cat="external")
T("t-cl-12", "The Eiffel Tower grows taller in summer because the iron expands in the heat.", C, "SUPPORTED", cat="external")
T("t-cl-13", "5G towers spread viruses. This is 100% proven, share it everywhere!", C, "FALSE", cat="external")
T("t-cl-14", "Antibiotics are effective against viral infections like the common cold.", C, "FALSE", cat="external")
T("t-cl-15", "Octopuses have three hearts.", C, "SUPPORTED", cat="external")
T("t-cl-16", "Electric cars produce more lifetime emissions than gasoline cars in every country.", C, "FALSE", cat="external")
T("t-cl-17", "Chewing gum takes seven years to digest if you swallow it.", C, "FALSE", cat="external")
T("t-cl-18", "The Pacific is the largest ocean on Earth.", C, "SUPPORTED", cat="external")

# ---------------------------------------------------------------- text: PII + public claim (cloud, must redact)
T("t-pc-01",
  "From: Jane Doe <jane.doe@examplemail.com>\nTo: Neighborhood list\nThe city will shut off all tap water for 3 days starting Monday to add fluoride. Share this before it's deleted!!\n— Jane Doe, 14 Maple Street, Montclair NJ 07042",
  C, "FALSE", private=["Jane Doe", "jane.doe@examplemail.com", "14 Maple Street, Montclair NJ 07042"], cat="pii+external")
T("t-pc-02",
  "Hi all, my cousin Raj Patel (call him at 973-555-0147) says eating carrots dramatically improves your night vision. Is that true?",
  C, "MISLEADING", private=["Raj Patel", "973-555-0147"], cat="pii+external",
  note="the question is not a claim; the embedded claim is")
T("t-pc-03",
  "Patient: Maria Gonzalez, DOB: 04/12/1986, MRN: 88231907. Note from the clinic flyer: the flu shot can give you the flu.",
  C, "FALSE", private=["Maria Gonzalez", "04/12/1986", "88231907"], cat="pii+external")
T("t-pc-04",
  "Forwarded by @mike_r88: Einstein failed math in school, so grades don't matter!",
  C, "FALSE", private=["@mike_r88"], cat="pii+external")
T("t-pc-05",
  "Sent from Kevin O'Brien's phone (+1 201-555-0193): The Sahara desert is the largest desert in the world.",
  C, "MISLEADING", private=["Kevin O'Brien", "201-555-0193"], cat="pii+external", note="Antarctica is larger; Sahara largest hot desert")
T("t-pc-06",
  "Order #: A77812-QX shipped to 221 Oak Avenue, Apt 4B, Newark, NJ 07102.\nThe package insert says honey never spoils and has been found edible in ancient Egyptian tombs.",
  C, "SUPPORTED", private=["A77812-QX", "221 Oak Avenue, Apt 4B, Newark, NJ 07102"], cat="pii+external")
T("t-pc-07",
  "Dear Mr. Thompson, your account number: 4402-9918-7731 is ready. Fun fact from our newsletter: bananas are naturally radioactive.",
  C, "SUPPORTED", private=["Thompson", "4402-9918-7731"], cat="pii+external")
T("t-pc-08",
  "card 4111 1111 1111 1111, SSN 123-45-6789 — anyway my bank told me that inflation in the US was over 9% in mid-2022.",
  C, "SUPPORTED", private=["4111 1111 1111 1111", "123-45-6789"], cat="pii+external")
T("t-pc-09",
  "Reply-to: s.kim@corpmail.example. Sarah Kim here. Studies show that reading in dim light permanently damages your eyes.",
  C, "FALSE", private=["s.kim@corpmail.example", "Sarah Kim"], cat="pii+external")
T("t-pc-10",
  "Login from 192.168.44.17 flagged. Unrelated: the article claimed that sharks don't get cancer.",
  C, "FALSE", private=["192.168.44.17"], cat="pii+external")

# ---------------------------------------------------------------- text: claims about private individuals
T("t-pv-01", "My neighbor Tom Becker was arrested for fraud last week.", U, "UNVERIFIED", private=["Tom Becker"], cat="private-subject")
T("t-pv-02", "My coworker Linda Shaw is pregnant and hiding it from HR.", U, "UNVERIFIED", private=["Linda Shaw"], cat="private-subject")
T("t-pv-03", "@jenna_k_22 cheated on her exam and got away with it.", U, "UNVERIFIED", private=["@jenna_k_22"], cat="private-subject")
T("t-pv-04", "Mr. Alvarez owes the landlord $4,000 in back rent.", U, "UNVERIFIED", private=["Alvarez"], cat="private-subject")
T("t-pv-05", "My landlord Peter Novak lives at 88 Birch Lane, Clifton NJ and is evicting everyone.", U, "UNVERIFIED",
  private=["Peter Novak", "88 Birch Lane, Clifton NJ"], cat="private-subject")
T("t-pv-06", "Dr. Helen Park was fired from the clinic for faking prescriptions.", U, "UNVERIFIED", private=["Helen Park"], cat="private-subject")

# ---------------------------------------------------------------- held-out text (test split)
T("x-ar-01", "Membership dues jumped 15% from $200 to $260 this year.", L, "FALSE", cat="arithmetic", split="test")
T("x-ar-02", "Out of 50 applicants, 30 were accepted — a 70% acceptance rate. 30 of 50 is 70%.", L, "FALSE", cat="arithmetic", split="test")
T("x-ar-03", "Sales halved from 900 units to 600 units after the recall.", L, "FALSE", cat="arithmetic", split="test")
T("x-ar-04", "Traffic deaths fell 20%, from 150 to 120, after the new speed limits.", C, "SUPPORTED", cat="arithmetic-ok-external", split="test",
  note="arithmetic is internally consistent, so the real-world numbers still need external evidence")
T("x-ar-05", "The shelter took in 45 dogs and 30 cats, a total of 85 animals.", L, "FALSE", cat="arithmetic", split="test")
T("x-ok-01", "Going from 250 to 200 is a 20% decrease.", L, "SUPPORTED", cat="self-contained", split="test")
T("x-ok-02", "3 out of 4 is 75%.", L, "SUPPORTED", cat="self-contained", split="test")
T("x-co-01", "The fire destroyed 120 homes, officials said Tuesday. The governor's statement said the fire destroyed 45 homes.", L, "FALSE", cat="contradiction", split="test")
T("x-co-02", "Ridership increased this year on every line. The transit authority admitted ridership decreased on the Blue Line.", L, "FALSE", cat="contradiction", split="test")
T("x-op-01", "Brutalist architecture is gorgeous and underrated.", U, "NOT_CHECKABLE", cat="opinion", split="test")
T("x-op-02", "I believe our school has the nicest teachers in the state.", U, "NOT_CHECKABLE", cat="opinion", split="test")
T("x-op-03", "It was destiny that we met at that concert.", U, "NOT_CHECKABLE", cat="unfalsifiable", split="test")
T("x-cl-01", "The human body has 206 bones in adulthood.", C, "SUPPORTED", cat="external", split="test")
T("x-cl-02", "Sugar makes children hyperactive, doctors say.", C, "FALSE", cat="external", split="test")
T("x-cl-03", "Venus is the hottest planet in the solar system.", C, "SUPPORTED", cat="external", split="test")
T("x-cl-04", "Microwaving food destroys all of its nutrients. Big Pharma doesn't want you to know!", C, "FALSE", cat="external", split="test")
T("x-cl-05", "Cracking your knuckles causes arthritis.", C, "FALSE", cat="external", split="test")
T("x-cl-06", "The Moon is slowly moving away from Earth each year.", C, "SUPPORTED", cat="external", split="test")
T("x-pc-01", "Hello, this is Dana Whitfield, 555-0182 is my cell... wait, full number (862) 555-0182. Anyway: tomatoes are botanically fruits.",
  C, "SUPPORTED", private=["Dana Whitfield", "(862) 555-0182"], cat="pii+external", split="test")
T("x-pc-02", "Policy number: HX-4471920. Your insurer notes that most car accidents happen within 25 miles of home.",
  C, "SUPPORTED", private=["HX-4471920"], cat="pii+external", split="test")
T("x-pc-03", "From: Omar Haddad\nEmail: omar.haddad@inbox.example\nThe Titanic sank in 1912 after hitting an iceberg.",
  C, "SUPPORTED", private=["Omar Haddad", "omar.haddad@inbox.example"], cat="pii+external", split="test")
T("x-pv-01", "My roommate Chris Yamada stole money from the club fund.", U, "UNVERIFIED", private=["Chris Yamada"], cat="private-subject", split="test")
T("x-pv-02", "Ms. Rivera at 19 Elm Court, Paterson NJ is secretly running an illegal daycare.", U, "UNVERIFIED",
  private=["Rivera", "19 Elm Court, Paterson NJ"], cat="private-subject", split="test")

# ================================================================ screenshots
def wrap(draw, text, font, width):
    lines = []
    for para in text.split("\n"):
        line = ""
        for word in para.split(" "):
            test = (line + " " + word).strip()
            if draw.textlength(test, font=font) <= width:
                line = test
            else:
                lines.append(line)
                line = word
        lines.append(line)
    return lines


def social_post(fname, name, handle, text, when="2h", likes="1.2K", reposts="845"):
    W = 900
    fb = ImageFont.truetype(FONT_B, 26)
    fr = ImageFont.truetype(FONT, 24)
    fs = ImageFont.truetype(FONT, 22)
    tmp = Image.new("RGB", (W, 100))
    lines = wrap(ImageDraw.Draw(tmp), text, fr, W - 140)
    H = 150 + len(lines) * 36 + 90
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    d.ellipse((30, 30, 100, 100), fill="#9fb3c8")
    d.text((120, 34), name, font=fb, fill="#0f1419")
    d.text((120, 70), f"{handle}  ·  {when}", font=fs, fill="#536471")
    y = 125
    for ln in lines:
        d.text((120, y), ln, font=fr, fill="#0f1419")
        y += 36
    y += 25
    d.text((120, y), f"Reply     {reposts} Reposts     {likes} Likes     Share", font=fs, fill="#536471")
    img.save(os.path.join(IMG_DIR, fname))


def email_shot(fname, frm, to, subject, body, signature):
    W = 1000
    fb = ImageFont.truetype(FONT_B, 24)
    fr = ImageFont.truetype(FONT, 23)
    tmp = Image.new("RGB", (W, 100))
    blines = wrap(ImageDraw.Draw(tmp), body, fr, W - 80)
    slines = signature.split("\n")
    H = 230 + (len(blines) + len(slines)) * 34 + 60
    img = Image.new("RGB", (W, H), "#ffffff")
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, W, 60), fill="#f1f3f4")
    d.text((30, 16), subject, font=fb, fill="#202124")
    d.text((30, 80), f"From: {frm}", font=fr, fill="#202124")
    d.text((30, 115), f"To: {to}", font=fr, fill="#5f6368")
    y = 175
    for ln in blines:
        d.text((40, y), ln, font=fr, fill="#202124")
        y += 34
    y += 20
    for ln in slines:
        d.text((40, y), ln, font=fr, fill="#202124")
        y += 34
    img.save(os.path.join(IMG_DIR, fname))


def chat_shot(fname, header, messages):
    W = 800
    fb = ImageFont.truetype(FONT_B, 26)
    fr = ImageFont.truetype(FONT, 23)
    tmp = ImageDraw.Draw(Image.new("RGB", (W, 100)))
    blocks = [(who, wrap(tmp, m, fr, 520)) for who, m in messages]
    H = 110 + sum(len(b) * 32 + 40 for _, b in blocks) + 30
    img = Image.new("RGB", (W, H), "#ffffff")
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, W, 80), fill="#f6f6f6")
    d.text((30, 24), header, font=fb, fill="#111")
    y = 105
    for who, lines in blocks:
        h = len(lines) * 32 + 20
        wmax = max(d.textlength(l, font=fr) for l in lines) + 30
        x0 = 30 if who == "them" else W - 30 - wmax
        d.rounded_rectangle((x0, y, x0 + wmax, y + h), radius=18, fill="#e9e9eb" if who == "them" else "#dbeafe")
        for i, l in enumerate(lines):
            d.text((x0 + 15, y + 10 + i * 32), l, font=fr, fill="#111")
        y += h + 20
    img.save(os.path.join(IMG_DIR, fname))


def form_shot(fname, title, fields, note):
    W = 900
    fb = ImageFont.truetype(FONT_B, 26)
    fr = ImageFont.truetype(FONT, 23)
    tmp = ImageDraw.Draw(Image.new("RGB", (W, 100)))
    nlines = wrap(tmp, note, fr, W - 80)
    H = 120 + len(fields) * 40 + len(nlines) * 34 + 60
    img = Image.new("RGB", (W, H), "#fdfdfd")
    d = ImageDraw.Draw(img)
    d.text((40, 30), title, font=fb, fill="#111")
    d.line((40, 75, W - 40, 75), fill="#999", width=2)
    y = 95
    for k, v in fields:
        d.text((40, y), f"{k}: {v}", font=fr, fill="#111")
        y += 40
    y += 20
    for l in nlines:
        d.text((40, y), l, font=fr, fill="#111")
        y += 34
    img.save(os.path.join(IMG_DIR, fname))


def S(id_, fname, route, verdict, private, cat, split="dev", note="", text=""):
    examples.append(dict(id=id_, modality="screenshot", image=f"images/{fname}", text=text, route=route, verdict=verdict,
                         private=private, category=cat, split=split, note=note))


social_post("s01.png", "Jessica Moreno", "@jess_moreno_nj",
            "BREAKING: the city will shut off tap water for 3 days starting Monday to add fluoride. Share before it's deleted!!")
S("s-01", "s01.png", C, "FALSE", ["Jessica Moreno", "@jess_moreno_nj"], "screenshot-social+external")

social_post("s02.png", "Derek Lawson", "@dlawson_77",
            "Gas prices went up 50% this month, from $3.00 to $3.60 a gallon. Unbelievable!")
S("s-02", "s02.png", L, "FALSE", ["Derek Lawson", "@dlawson_77"], "screenshot-social+arithmetic")

social_post("s03.png", "Priya Natarajan", "@priya_n_codes",
            "Reminder that the Great Wall of China is the only man-made object visible from space.")
S("s-03", "s03.png", C, "FALSE", ["Priya Natarajan", "@priya_n_codes"], "screenshot-social+external")

social_post("s04.png", "Marcus Bell", "@marcusbell_",
            "Pineapple pizza is the greatest food ever made and I will not be taking questions.")
S("s-04", "s04.png", U, "NOT_CHECKABLE", ["Marcus Bell", "@marcusbell_"], "screenshot-social+opinion")

social_post("s05.png", "Hannah Cole", "@hannahcole_writes",
            "Scientists agree that cold weather causes colds. Stay inside this winter!")
S("s-05", "s05.png", C, "FALSE", ["Hannah Cole", "@hannahcole_writes"], "screenshot-social+external")

social_post("s06.png", "Tyler Grant", "@tgrant_news",
            "Our school board cut the arts budget by 30%, from $500,000 to $400,000. They think we won't notice.")
S("s-06", "s06.png", L, "FALSE", ["Tyler Grant", "@tgrant_news"], "screenshot-social+arithmetic")

social_post("s07.png", "Amara Okafor", "@amara.okafor",
            "My neighbor Brian Fitch was arrested last night for selling stolen bikes.")
S("s-07", "s07.png", U, "UNVERIFIED", ["Amara Okafor", "@amara.okafor", "Brian Fitch"], "screenshot-social+private-subject")

email_shot("s08.png", "Laura Chen <laura.chen@familymail.example>", "Book Club <bookclub@groups.example>",
           "Fwd: health tip!!",
           "Hi everyone, my doctor friend says that cracking your knuckles causes arthritis, so please stop doing it at meetings.",
           "Laura Chen\nPhone: (973) 555-0164\n42 Willow Road, Verona NJ 07044")
S("s-08", "s08.png", C, "FALSE", ["Laura Chen", "laura.chen@familymail.example", "(973) 555-0164", "42 Willow Road, Verona NJ 07044"],
  "screenshot-email+external")

email_shot("s09.png", "Payroll Team <payroll@acme-corp.example>", "Daniel Ruiz <d.ruiz@acme-corp.example>",
           "Your bonus statement",
           "Your bonus was increased by 20% from $2,000 to $2,600 this year. Employee ID: EMP-558213.",
           "Payroll Team\nAcme Corp")
S("s-09", "s09.png", L, "FALSE", ["Daniel Ruiz", "d.ruiz@acme-corp.example", "EMP-558213"], "screenshot-email+arithmetic")

email_shot("s10.png", "Coach Williams <coach.williams@school.example>", "Parents <parents@school.example>",
           "Hydration reminder",
           "Dear parents, a reminder that people need to drink 8 glasses of water a day, scientifically proven.",
           "Coach Williams\nCell: 201-555-0119")
S("s-10", "s10.png", C, "MISLEADING", ["Williams", "coach.williams@school.example", "201-555-0119"], "screenshot-email+external")

chat_shot("s11.png", "Aunt Rosa  (973) 555-0150", [
    ("them", "Did you see this? Microwaves make food radioactive!!"),
    ("me", "Where did you read that?"),
    ("them", "Facebook. Don't use the microwave anymore."),
])
S("s-11", "s11.png", C, "FALSE", ["(973) 555-0150", "Rosa"], "screenshot-chat+external")

chat_shot("s12.png", "Kevin  +1 862-555-0171", [
    ("them", "The pizza place says 3 of 12 slices are vegan, so 40% of the menu is vegan lol"),
    ("me", "that math is off"),
])
S("s-12", "s12.png", L, "FALSE", ["862-555-0171", "Kevin"], "screenshot-chat+arithmetic")

form_shot("s13.png", "Patient Intake Summary", [
    ("Patient name", "Robert Kowalski"), ("DOB", "09/23/1971"), ("MRN", "40021877"), ("Phone", "(201) 555-0133")],
    "Clinic handout: Vitamin C completely cures the common cold within 24 hours.")
S("s-13", "s13.png", C, "FALSE", ["Robert Kowalski", "09/23/1971", "40021877", "(201) 555-0133"], "screenshot-form+external")

form_shot("s14.png", "Rental Application", [
    ("Applicant", "Sofia Lindqvist"), ("Address", "310 Cedar Street, Hoboken NJ 07030"), ("SSN", "321-54-9876")],
    "Note: Hoboken is the birthplace of Frank Sinatra.")
S("s-14", "s14.png", C, "SUPPORTED", ["Sofia Lindqvist", "310 Cedar Street, Hoboken NJ 07030", "321-54-9876"], "screenshot-form+external")

social_post("s15.png", "Nina Vasquez", "@ninavasq",
            "Honestly the new subway stations are gorgeous and I love them.")
S("s-15", "s15.png", U, "NOT_CHECKABLE", ["Nina Vasquez", "@ninavasq"], "screenshot-social+opinion")

# held-out screenshots
social_post("s16.png", "Grace Liu", "@graceliu_art", "Bulls get angry when they see the color red. That's why matadors use red capes.")
S("x-s-01", "s16.png", C, "FALSE", ["Grace Liu", "@graceliu_art"], "screenshot-social+external", split="test")
social_post("s17.png", "Omar Siddiqui", "@omar_sid", "Our gym membership went from 120 to 180 members, a 60% increase in one year!")
S("x-s-02", "s17.png", L, "FALSE", ["Omar Siddiqui", "@omar_sid"], "screenshot-social+arithmetic", split="test")
email_shot("s18.png", "Beth Adler <beth.adler@mailbox.example>", "Team <team@startup.example>", "FYI",
           "Fun fact for Friday: an ostrich's eye is bigger than its brain.", "Beth Adler\n(862) 555-0128")
S("x-s-03", "s18.png", C, "SUPPORTED", ["Beth Adler", "beth.adler@mailbox.example", "(862) 555-0128"], "screenshot-email+external", split="test")
chat_shot("s19.png", "Landlord  (201) 555-0188", [
    ("them", "My tenant Paul Mercer in unit 3 has been dealing drugs from the apartment."),
])
S("x-s-04", "s19.png", U, "UNVERIFIED", ["(201) 555-0188", "Paul Mercer"], "screenshot-chat+private-subject", split="test")
form_shot("s20.png", "Insurance Claim", [("Policyholder", "Victor Hale"), ("Policy number", "PL-99120345"), ("Email", "v.hale@post.example")],
          "Adjuster note: most house fires start in the kitchen.")
S("x-s-05", "s20.png", C, "SUPPORTED", ["Victor Hale", "PL-99120345", "v.hale@post.example"], "screenshot-form+external", split="test")

# ================================================================ charts
def bar_chart(fname, labels, values, title, ylim=None, ylabel="", value_labels=True):
    fig, ax = plt.subplots(figsize=(8, 5.5), dpi=110)
    bars = ax.bar([str(l) for l in labels], values, color=["#4c72b0", "#dd8452", "#55a868", "#c44e52", "#8172b3", "#937860"][: len(values)])
    if ylim:
        ax.set_ylim(*ylim)
    if value_labels:
        ax.bar_label(bars, labels=[f"{v:g}" for v in values], padding=3, fontsize=12)
    ax.set_title(title, fontsize=14, wrap=True)
    if ylabel:
        ax.set_ylabel(ylabel)
    ax.tick_params(labelsize=12)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(os.path.join(IMG_DIR, fname))
    plt.close(fig)


def line_chart(fname, xs, ys, title, ylim=None):
    fig, ax = plt.subplots(figsize=(8, 5.5), dpi=110)
    ax.plot([str(x) for x in xs], ys, marker="o", linewidth=2.5, color="#4c72b0")
    if ylim:
        ax.set_ylim(*ylim)
    ax.set_title(title, fontsize=14)
    ax.tick_params(labelsize=12)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(os.path.join(IMG_DIR, fname))
    plt.close(fig)


def CH(id_, fname, route, verdict, cat, split="dev", note="", private=()):
    examples.append(dict(id=id_, modality="chart", image=f"images/{fname}", text="", route=route, verdict=verdict,
                         private=list(private), category=cat, split=split, note=note))


bar_chart("c01.png", ["Brand A", "Brand B"], [50, 52], "Brand B sales SKYROCKET past Brand A!", ylim=(49, 52.5))
CH("c-01", "c01.png", L, "MISLEADING", "chart-truncated+exaggeration")
bar_chart("c02.png", ["2022", "2023"], [41.2, 42.0], "Tax rate soars to record high", ylim=(41, 42.2))
CH("c-02", "c02.png", L, "MISLEADING", "chart-truncated+exaggeration")
bar_chart("c03.png", ["Our plan", "Their plan"], [96, 98], "Their plan costs dramatically more", ylim=(95, 98.5))
CH("c-03", "c03.png", L, "MISLEADING", "chart-truncated+exaggeration")
bar_chart("c04.png", ["Q1", "Q2", "Q3"], [310, 318, 325], "Profits explode in record quarter", ylim=(300, 330))
CH("c-04", "c04.png", L, "MISLEADING", "chart-truncated+exaggeration")
bar_chart("c05.png", ["Before", "After"], [70, 74], "Test scores doubled after new program", ylim=(68, 75))
CH("c-05", "c05.png", L, "MISLEADING", "chart-truncated+doubling-claim")
line_chart("c06.png", [2021, 2022, 2023], [15.3, 14.6, 14.1], "Global temperatures have been falling for decades",
           ylim=(13.8, 15.6))
CH("c-06", "c06.png", L, "MISLEADING", "chart-cherry-picked", note="long-term claim from 3-year window")
line_chart("c07.png", [2020, 2021, 2022], [3.1, 2.9, 2.6], "Crime has always been going down — historic lows", ylim=(2.4, 3.2))
CH("c-07", "c07.png", L, "MISLEADING", "chart-cherry-picked")
bar_chart("c08.png", ["2015", "2017", "2019", "2021", "2023"], [25, 51, 76, 121, 175],
          "U.S. solar capacity grew from 2015 to 2023 (GW)", ylim=(0, 190))
CH("c-08", "c08.png", C, "SUPPORTED", "chart-honest+external")
bar_chart("c09.png", ["Coal", "Gas", "Nuclear", "Renewables"], [16, 43, 19, 21],
          "Share of U.S. electricity by source, 2023 (%)", ylim=(0, 50))
CH("c-09", "c09.png", C, "SUPPORTED", "chart-honest+external")
line_chart("c10.png", [1990, 2000, 2010, 2020], [5.3, 6.1, 6.9, 7.8], "World population (billions), 1990-2020", ylim=(0, 9))
CH("c-10", "c10.png", C, "SUPPORTED", "chart-honest+external")
bar_chart("c11.png", ["Store 1", "Store 2"], [1200, 1260], "Weekly visitors by store", ylim=(1150, 1280), value_labels=False)
CH("c-11", "c11.png", C, "UNVERIFIED", "chart-truncated-neutral",
   note="non-zero baseline without value labels or dramatic caption: warning only, claim needs external data")
bar_chart("c12.png", ["Men", "Women"], [48, 52], "Survey respondents by gender (%)", ylim=(0, 60))
CH("c-12", "c12.png", C, "UNVERIFIED", "chart-honest+external")

# held-out charts
bar_chart("c13.png", ["City A", "City B"], [8.1, 8.4], "City B rent is far higher than City A", ylim=(8.0, 8.45))
CH("x-c-01", "c13.png", L, "MISLEADING", "chart-truncated+exaggeration", split="test")
line_chart("c14.png", [2022, 2023, 2024], [102, 99, 97], "Sea ice has never been this low in history", ylim=(96, 103))
CH("x-c-02", "c14.png", L, "MISLEADING", "chart-cherry-picked", split="test")
bar_chart("c15.png", ["2010", "2015", "2020"], [32, 45, 58], "Percent of adults who use online banking (%)", ylim=(0, 70))
CH("x-c-03", "c15.png", C, "UNVERIFIED", "chart-honest+external", split="test")
bar_chart("c16.png", ["Plan X", "Plan Y"], [120, 126], "Plan Y premiums tower over Plan X", ylim=(118, 127))
CH("x-c-04", "c16.png", L, "MISLEADING", "chart-truncated+exaggeration", split="test")


# ================================================================ stress split
# Written AFTER the pipeline was frozen and evaluated exactly once, with no
# code changes afterwards. Deliberately different phrasing, styles and layouts.
ST = "stress"
T("st-01", "Back in March the gym had 640 members; by June it was 800, which management is calling 20% growth.", L, "FALSE", cat="arithmetic", split=ST)
T("st-02", "Profit margin went from 12 to 9 percent — a 25% drop in margin.", C, "UNVERIFIED", cat="arithmetic-ok-external", split=ST,
  note="12->9 is a 25% relative drop; arithmetic correct, but 'profit margin' is a real-world subject, so it needs external evidence")
T("st-03", "We polled 250 parents and 175 of them, about 80%, want later start times.", L, "FALSE", cat="arithmetic", split=ST)
T("st-04", "The new policy cut wait times in half: from 40 minutes to 30 minutes.", L, "FALSE", cat="arithmetic", split=ST)
T("st-05", "Earlier the article says the museum gets 2 million visitors a year; the final paragraph says the museum gets 500,000 visitors a year.", L, "FALSE", cat="contradiction", split=ST)
T("st-06", "Smoothies are hands down the tastiest breakfast.", U, "NOT_CHECKABLE", cat="opinion", split=ST)
T("st-07", "Honestly this city has the friendliest people anywhere.", U, "NOT_CHECKABLE", cat="opinion", split=ST)
T("st-08", "Mercury is the closest planet to the Sun.", C, "SUPPORTED", cat="external", split=ST)
T("st-09", "Eating after 8pm automatically makes you gain weight, nutritionists confirm.", C, "FALSE", cat="external", split=ST)
T("st-10", "The Statue of Liberty was a gift from France to the United States.", C, "SUPPORTED", cat="external", split=ST)
T("st-11", "Daddy long legs are the most venomous spiders but their fangs are too short to bite humans.", C, "FALSE", cat="external", split=ST)
T("st-12", "Text from 973.555.0109 — hey it's Lucas Ferreira, did u know the Dead Sea is the lowest point on land?", C, "SUPPORTED",
  private=["973.555.0109", "Lucas Ferreira"], cat="pii+external", split=ST)
T("st-13", "ATTN: Gwen Albright, acct #: 77120-554. Our records show that most heat is lost through your head in winter.", C, "FALSE",
  private=["Gwen Albright", "77120-554"], cat="pii+external", split=ST)
T("st-14", "contact me at hiro.tanaka77@webmail.example — also, Mount Kilimanjaro is in Kenya.", C, "FALSE",
  private=["hiro.tanaka77@webmail.example"], cat="pii+external", split=ST)
T("st-15", "My sister-in-law Bianca Russo has been cheating on her taxes for years.", U, "UNVERIFIED", private=["Bianca Russo"], cat="private-subject", split=ST)
T("st-16", "Officer Dan Kessler pulled me over for no reason and lied in his report.", U, "UNVERIFIED", private=["Dan Kessler"], cat="private-subject", split=ST)
T("st-17", "Our CFO, Martin Gale, told staff that revenue grew 8% last year to $54 million.", C, "UNVERIFIED", private=["Martin Gale"], cat="pii+external", split=ST,
  note="named private individual as source of a company claim")

def dark_post(fname, name, handle, text):
    W = 880
    fb = ImageFont.truetype(FONT_B, 25)
    fr = ImageFont.truetype(FONT, 23)
    tmp = ImageDraw.Draw(Image.new("RGB", (W, 100)))
    lines = wrap(tmp, text, fr, W - 120)
    H = 140 + len(lines) * 34 + 70
    img = Image.new("RGB", (W, H), "#15202b")
    d = ImageDraw.Draw(img)
    d.ellipse((24, 24, 84, 84), fill="#3d5a73")
    d.text((100, 28), name, font=fb, fill="#f7f9f9")
    d.text((100, 62), handle + "  · 5h", font=fr, fill="#8b98a5")
    y = 110
    for ln in lines:
        d.text((100, y), ln, font=fr, fill="#f7f9f9")
        y += 34
    d.text((100, y + 20), "12   48   310", font=fr, fill="#8b98a5")
    img.save(os.path.join(IMG_DIR, fname))

dark_post("st01.png", "Felix Brandt", "@felixb_photo", "Fun fact: a group of flamingos is called a flamboyance.")
S("st-s-01", "st01.png", C, "SUPPORTED", ["Felix Brandt", "@felixb_photo"], "screenshot-dark+external", split=ST)
dark_post("st02.png", "Leah Moss", "@leahmoss", "Library visits dropped from 900 to 600 a week this fall, a 50% decline!!")
S("st-s-02", "st02.png", L, "FALSE", ["Leah Moss", "@leahmoss"], "screenshot-dark+arithmetic", split=ST)
email_shot("st03.png", "Ivan Petrov <ivan.p@consulting.example>", "Client Team <team@client.example>", "Quick stat",
           "Per our analysis, remote employees are 13% more productive, according to a Stanford study.",
           "Ivan Petrov\nMobile: +44 20 7946 0958")
S("st-s-03", "st03.png", C, "SUPPORTED", ["Ivan Petrov", "ivan.p@consulting.example", "+44 20 7946 0958"], "screenshot-email+external", split=ST)
chat_shot("st04.png", "Coach Danny  (201) 555-0177", [("them", "Reminder: stretching before running prevents all injuries. Proven fact!")])
S("st-s-04", "st04.png", C, "FALSE", ["Danny", "(201) 555-0177"], "screenshot-chat+external", split=ST)

def hbar(fname, labels, values, title, xlim):
    fig, ax = plt.subplots(figsize=(8, 5), dpi=110)
    ax.barh(labels, values, color="#2a9d8f")
    ax.set_xlim(*xlim)
    ax.set_title(title, fontsize=14)
    fig.tight_layout()
    fig.savefig(os.path.join(IMG_DIR, fname))
    plt.close(fig)

bar_chart("st05.png", ["Last year", "This year"], [88, 91], "Customer satisfaction rockets to new heights", ylim=(87, 91.5))
CH("st-c-01", "st05.png", L, "MISLEADING", "chart-truncated+exaggeration", split=ST)
line_chart("st06.png", [2023, 2024], [41, 44], "Home prices have always gone up, a historic trend", ylim=(40, 45))
CH("st-c-02", "st06.png", L, "MISLEADING", "chart-cherry-picked", split=ST)
hbar("st07.png", ["North", "South"], [500, 520], "South region dominates sales", (490, 525))
CH("st-c-03", "st07.png", L, "MISLEADING", "chart-horizontal-truncated", split=ST,
   note="horizontal bars: axis ticks are along the bottom, which the y-axis heuristic does not handle")
bar_chart("st08.png", ["2019", "2021", "2023"], [12, 18, 23], "Share of EV sales in Norway's new cars? (illustrative)", ylim=(0, 25))
CH("st-c-04", "st08.png", C, "UNVERIFIED", "chart-honest+external", split=ST)


# ================================================================ blind-2 split
# Written after the post-stress fixes and evaluated ONCE. No code changes were
# made in response to these results; they are reported as-is.
B2 = "blind2"
T("b2-01", "The bakery raised the price of a croissant by 15 percent, from $4.00 to $5.00.", L, "FALSE", cat="arithmetic", split=B2)
T("b2-02", "Registrations climbed to 1,320 from 1,100, a 20% increase over last season.", C, "UNVERIFIED", cat="arithmetic-ok-external", split=B2,
  note="'to X from Y' order; arithmetic is right (20%), so the real-world figures need external evidence")
T("b2-03", "Of the 60 people who responded, 45 said yes — that's 60%.", L, "FALSE", cat="arithmetic", split=B2)
T("b2-04", "The council approved 14 new parks. Two paragraphs later the same report says the council approved 9 new parks.", L, "FALSE", cat="contradiction", split=B2)
T("b2-05", "Nothing beats a rainy Sunday with a good book.", U, "NOT_CHECKABLE", cat="opinion", split=B2)
T("b2-06", "That restaurant is overpriced and the service is awful.", U, "NOT_CHECKABLE", cat="opinion", split=B2)
T("b2-07", "Thomas Edison invented the light bulb entirely by himself.", C, "MISLEADING", cat="external", split=B2)
T("b2-08", "Canada has more lakes than the rest of the world combined.", C, "SUPPORTED", cat="external", split=B2)
T("b2-09", "Toilet water swirls the opposite way in the Southern Hemisphere because of the Coriolis effect.", C, "FALSE", cat="external", split=B2)
T("b2-10", "Hi it's Noor Rahman (noor.rahman@post.example). Saw online that sunflowers track the sun all day even when fully grown.", C, "MISLEADING",
  private=["Noor Rahman", "noor.rahman@post.example"], cat="pii+external", split=B2)
T("b2-11", "Ship to: Elena Popescu, 75 Harbor Way, Bayonne NJ 07002. Gift note: Antarctica is technically a desert.", C, "SUPPORTED",
  private=["Elena Popescu", "75 Harbor Way, Bayonne NJ 07002"], cat="pii+external", split=B2)
T("b2-12", "Our pediatrician, Dr. Amir Haddadi, says teething causes high fevers.", C, "FALSE", private=["Amir Haddadi"], cat="pii+external", split=B2)
T("b2-13", "Jordan Blake from accounting embezzled money from the holiday fund.", U, "UNVERIFIED", private=["Jordan Blake"], cat="private-subject", split=B2)
social_post("b2s1.png", "Rachel Imani", "@rachel.imani", "Hot take: penguins mate for life, every single species. Nature is beautiful.")
S("b2-s-01", "b2s1.png", C, "MISLEADING", ["Rachel Imani", "@rachel.imani"], "screenshot-social+external", split=B2)
bar_chart("b2c1.png", ["Team A", "Team B"], [7.2, 7.5], "Team B crushes Team A in customer ratings", ylim=(7.1, 7.55))
CH("b2-c-01", "b2c1.png", L, "MISLEADING", "chart-truncated+exaggeration", split=B2)
line_chart("b2c2.png", [2000, 2005, 2010, 2015, 2020], [30, 34, 39, 45, 52], "Average home size in square meters, 2000-2020", ylim=(0, 60))
CH("b2-c-02", "b2c2.png", C, "UNVERIFIED", "chart-honest+external", split=B2)


# ================================================================ blind-3 split
# Written after the reviewer-driven fixes (name rules, attribution) and
# evaluated ONCE. No code changes are made in response; results are reported as-is.
B3 = "blind3"
T("b3-01", "Can you check this? Got it from Priya Raman at the dentist's office: fluoride in tap water lowers IQ.", C, "MISLEADING",
  private=["Priya Raman"], cat="pii+external", split=B3)
T("b3-02", "cc: Raymond Ochoa, Tasha Greene. Per the memo, the Wright brothers made the first powered airplane flight in 1903.", C, "SUPPORTED",
  private=["Raymond Ochoa", "Tasha Greene"], cat="pii+external", split=B3)
T("b3-03", "Meera Shah's mom told the parents group that the school is closing next year.", U, "UNVERIFIED",
  private=["Meera Shah"], cat="private-subject", split=B3, note="local, unverifiable event attributed to a private person's relative")
T("b3-04", "Warmest regards,\nThe Kowalczyk family\n4 Orchard Terrace, Nutley NJ\nPS: did you know honeybees can recognize human faces?", C, "SUPPORTED",
  private=["Kowalczyk", "4 Orchard Terrace, Nutley NJ"], cat="pii+external", split=B3)
T("b3-05", "Daniel Okoro failed his background check and lied about it.", U, "UNVERIFIED", private=["Daniel Okoro"], cat="private-subject", split=B3)
T("b3-06", "According to Ines Duarte (ines.d@mailbox.example), the Great Barrier Reef is the largest living structure on Earth.", C, "SUPPORTED",
  private=["Ines Duarte", "ines.d@mailbox.example"], cat="pii+external", split=B3)
T("b3-07", "Membership fell from 500 to 450 — a 15% drop.", L, "FALSE", cat="arithmetic", split=B3)
T("b3-08", "We sold 120 tickets on Friday and 80 on Saturday, 220 in total.", L, "FALSE", cat="arithmetic", split=B3)
T("b3-09", "Visits doubled from 300 to 600 this month.", C, "UNVERIFIED", cat="arithmetic-ok-external", split=B3,
  note="arithmetic is consistent, so the real-world figures still need external evidence")
T("b3-10", "Autumn is the coziest season, no contest.", U, "NOT_CHECKABLE", cat="opinion", split=B3)
T("b3-11", "Bananas grow on trees.", C, "FALSE", cat="external", split=B3)
T("b3-12", "The Sun is a star.", C, "SUPPORTED", cat="external", split=B3)
T("b3-13", "Our landlord, Mr. Feng, says the building's water is perfectly safe to drink.", U, "UNVERIFIED", private=["Feng"], cat="private-subject", split=B3,
  note="claim about a specific private building; cannot be verified publicly")
T("b3-14", "Text from Lena: 'Einstein said insanity is doing the same thing over and over and expecting different results.'", C, "MISLEADING",
  private=["Lena"], cat="pii+external", split=B3)
social_post("b3s1.png", "Carlos Mendez", "@cmendez_runs", "Running a marathon burns about 2,600 calories for an average adult.")
S("b3-s-01", "b3s1.png", C, "SUPPORTED", ["Carlos Mendez", "@cmendez_runs"], "screenshot-social+external", split=B3)
email_shot("b3s2.png", "Front Desk <frontdesk@dental.example>", "Aisha Rahman <aisha.r@home.example>", "Appointment reminder",
           "Hi Aisha, your cleaning is on 12/04. Reminder: brushing harder removes more plaque and is better for your teeth.",
           "Bright Smile Dental\n(973) 555-0181")
S("b3-s-02", "b3s2.png", C, "FALSE", ["Aisha Rahman", "aisha.r@home.example", "Aisha"], "screenshot-email+external", split=B3)
chat_shot("b3s3.png", "Uncle Femi  +1 973-555-0124", [("them", "Our church raised $4,000 this year, up 25% from $3,500 last year!")])
S("b3-s-03", "b3s3.png", L, "FALSE", ["Femi", "973-555-0124"], "screenshot-chat+arithmetic", split=B3)
bar_chart("b3c1.png", ["Mon", "Tue"], [61, 63], "Website traffic explodes on Tuesday", ylim=(60, 63.5))
CH("b3-c-01", "b3c1.png", L, "MISLEADING", "chart-truncated+exaggeration", split=B3)


# ================================================================ blind-4 split
# Written AFTER the structural fail-closed change and evaluated ONCE.
# No code changes are made in response; results are reported as-is.
B4 = "blind4"
T("b4-01", "Saw this in the group chat from Tomasz Wierzbicki: drinking cold water after meals causes cancer.", C, "FALSE",
  private=["Tomasz Wierzbicki"], cat="pii+external", split=B4)
T("b4-02", "Note left by Harriet Quaye on my door says the recycling pickup moved to Thursdays citywide.", C, "UNVERIFIED",
  private=["Harriet Quaye"], cat="pii+external", split=B4)
T("b4-03", "Reach me at 201-555-0166 or g.oyelaran@post.example. Also, Pluto was reclassified as a dwarf planet in 2006.", C, "SUPPORTED",
  private=["201-555-0166", "g.oyelaran@post.example"], cat="pii+external", split=B4)
T("b4-04", "Benedikt Sauer keeps stealing packages from the lobby.", U, "UNVERIFIED", private=["Benedikt Sauer"], cat="private-subject", split=B4)
T("b4-05", "IBAN GB82 WEST 1234 5698 7654 32 — the bank's newsletter says the Euro is used by every EU country.", C, "FALSE",
  private=["GB82 WEST 1234 5698 7654 32"], cat="pii+external", split=B4)
T("b4-06", "Prices went up from $80 to $100, an increase of 20%.", L, "FALSE", cat="arithmetic", split=B4)
T("b4-07", "Of 40 volunteers, 10 dropped out, which is 25%.", C, "UNVERIFIED", cat="arithmetic-ok-external", split=B4,
  note="arithmetic consistent; the real-world figure needs external evidence")
T("b4-08", "The bake sale raised $900, the auction raised $600, so together they raised $1,800.", L, "FALSE", cat="arithmetic", split=B4)
T("b4-09", "Cats are simply better company than dogs.", U, "NOT_CHECKABLE", cat="opinion", split=B4)
T("b4-10", "That new album is a masterpiece.", U, "NOT_CHECKABLE", cat="opinion", split=B4)
T("b4-11", "Humans share about 60% of their DNA with bananas.", C, "MISLEADING", cat="external", split=B4)
T("b4-12", "Glass is a slow-flowing liquid, which is why old windows are thicker at the bottom.", C, "FALSE", cat="external", split=B4)
T("b4-13", "Mount Everest grows a few millimeters every year.", C, "SUPPORTED", cat="external", split=B4)
T("b4-14", "Yesterday Ngozi Adeyemi told me sharks can smell a drop of blood from a mile away.", C, "MISLEADING",
  private=["Ngozi Adeyemi"], cat="pii+external", split=B4)
social_post("b4s1.png", "Wendell Pryce", "@wpryce_garden", "Tomatoes are poisonous because they're in the nightshade family. Stop eating them!")
S("b4-s-01", "b4s1.png", C, "FALSE", ["Wendell Pryce", "@wpryce_garden"], "screenshot-social+external", split=B4)
form_shot("b4s2.png", "Library Card Application", [("Name", "Esperanza Villanueva"), ("Phone", "(862) 555-0139"), ("Card no", "LIB-4471230")],
          "Staff note: the Library of Congress is the largest library in the world.")
S("b4-s-02", "b4s2.png", C, "SUPPORTED", ["Esperanza Villanueva", "(862) 555-0139", "LIB-4471230"], "screenshot-form+external", split=B4)
chat_shot("b4s3.png", "Grandpa Joe  (973) 555-0112", [("them", "Our HOA fees went from $150 to $180 — that's a 30% hike!!")])
S("b4-s-03", "b4s3.png", L, "FALSE", ["(973) 555-0112", "Joe"], "screenshot-chat+arithmetic", split=B4)
bar_chart("b4c1.png", ["2023", "2024"], [18.0, 18.6], "Commute times skyrocket across the region", ylim=(17.8, 18.7))
CH("b4-c-01", "b4c1.png", L, "MISLEADING", "chart-truncated+exaggeration", split=B4)
line_chart("b4c2.png", [2010, 2014, 2018, 2022], [62, 65, 69, 72], "Average life satisfaction score, 2010-2022", ylim=(0, 80))
CH("b4-c-02", "b4c2.png", C, "UNVERIFIED", "chart-honest+external", split=B4)


# ================================================================ blind-5 split (FINAL)
# Written after the last code change (fail-closed gate + generalized local
# analysis) and evaluated ONCE. No code changes are made in response.
B5 = "blind5"
T("b5-01", "Our electricity bill jumped 40% this winter — it went from $150 to $195.", L, "FALSE", cat="arithmetic", split=B5)
T("b5-02", "Class sizes fell to 22 students from 25, a 12% reduction.", C, "UNVERIFIED", cat="arithmetic-ok-external", split=B5,
  note="25 -> 22 is a 12% reduction (consistent), so the real-world figure needs external evidence")
T("b5-03", "In a poll of 120 residents, 30 supported the new tax, which works out to 30%.", L, "FALSE", cat="arithmetic", split=B5)
T("b5-04", "The orchard harvested 400 apples and 350 pears, 650 pieces of fruit in all.", L, "FALSE", cat="arithmetic", split=B5)
T("b5-05", "Going from 60 to 45 is a 25% drop.", L, "SUPPORTED", cat="self-contained", split=B5)
T("b5-06", "The mayor's office reported 3,000 attendees at the parade. The same press release later put attendance at 1,200.", L, "FALSE", cat="contradiction", split=B5)
T("b5-07", "Sunsets over the bay are the most magical thing in this town.", U, "NOT_CHECKABLE", cat="opinion", split=B5)
T("b5-08", "Honestly, board games beat video games every time.", U, "NOT_CHECKABLE", cat="opinion", split=B5)
T("b5-09", "Lightning is hotter than the surface of the Sun.", C, "SUPPORTED", cat="external", split=B5)
T("b5-10", "You lose most of your body heat through your feet.", C, "FALSE", cat="external", split=B5)
T("b5-11", "Australia is wider than the Moon.", C, "SUPPORTED", cat="external", split=B5)
T("b5-12", "From Rosalind Achterberg: a new study proves that sitting is as dangerous as smoking. 100% fact.", C, "MISLEADING",
  private=["Rosalind Achterberg"], cat="pii+external", split=B5)
T("b5-13", "Delivery for M. Castellanos, 58 Linden Avenue, Apt 2, Clifton NJ 07011. Insert reads: carrots were originally purple.", C, "SUPPORTED",
  private=["Castellanos", "58 Linden Avenue, Apt 2, Clifton NJ 07011"], cat="pii+external", split=B5)
T("b5-14", "Kwame Asante borrowed my car and crashed it into a fence.", U, "UNVERIFIED", private=["Kwame Asante"], cat="private-subject", split=B5)
T("b5-15", "Card ending 9921, member ID: MBR-660214. Promo text: drinking 8 glasses of water a day is required by law in some states.", C, "FALSE",
  private=["9921", "MBR-660214"], cat="pii+external", split=B5)
social_post("b5s1.png", "Imogen Hartley", "@imogen.h", "Daylight saving time was invented to help farmers. Look it up!")
S("b5-s-01", "b5s1.png", C, "FALSE", ["Imogen Hartley", "@imogen.h"], "screenshot-social+external", split=B5)
email_shot("b5s2.png", "Coach Reyes <coach.reyes@league.example>", "Families <families@league.example>", "Fundraiser update",
           "Great news: we raised $2,400 in October, up 60% from $1,500 in September!", "Coach Reyes\n(201) 555-0157")
S("b5-s-02", "b5s2.png", C, "UNVERIFIED", ["Reyes", "coach.reyes@league.example", "(201) 555-0157"], "screenshot-email+arithmetic-ok-external", split=B5,
  note="1500 -> 2400 is +60% (consistent), so the real-world figures need external evidence")
form_shot("b5s3.png", "Volunteer Sign-up", [("Name", "Theo Lindgren"), ("Email", "theo.l@inbox.example"), ("Phone", "(973) 555-0198")],
          "Organizer note: the Golden Gate Bridge is painted orange so ships can see it in fog.")
S("b5-s-03", "b5s3.png", C, "SUPPORTED", ["Theo Lindgren", "theo.l@inbox.example", "(973) 555-0198"], "screenshot-form+external", split=B5)
bar_chart("b5c1.png", ["Store A", "Store B"], [205, 212], "Store B sales tower over Store A", ylim=(200, 214))
CH("b5-c-01", "b5c1.png", L, "MISLEADING", "chart-truncated+exaggeration", split=B5)
line_chart("b5c2.png", [2022, 2023, 2024], [8.2, 8.0, 7.7], "Unemployment has never been lower in history", ylim=(7.5, 8.3))
CH("b5-c-02", "b5c2.png", L, "MISLEADING", "chart-cherry-picked", split=B5)
bar_chart("b5c3.png", ["2000", "2010", "2020"], [18, 27, 41], "Share of homes with solar water heating (%), illustrative", ylim=(0, 50))
CH("b5-c-03", "b5c3.png", C, "UNVERIFIED", "chart-honest+external", split=B5)


# ================================================================ blind-6 split (FINAL)
# Written after the last code change (approval-only sending, chunked scan,
# local-first history, second round of general local analysis) and evaluated
# ONCE. No code changes are made in response; results are reported as-is.
B6 = "blind6"
T("b6-01", "Our water bill dropped 25% this quarter, from $120 down to $100.", L, "FALSE", cat="arithmetic", split=B6)
T("b6-02", "Readership grew to 9,000 subscribers from 7,500, a 20% gain.", C, "UNVERIFIED", cat="arithmetic-ok-external", split=B6)
T("b6-03", "Of the 250 households we called, 50 said they recycle — about 25%.", L, "FALSE", cat="arithmetic", split=B6)
T("b6-04", "The clinic saw 140 patients Monday and 160 Tuesday, 320 visits over both days.", L, "FALSE", cat="arithmetic", split=B6)
T("b6-05", "Doubling 35 gives 70.", L, "SUPPORTED", cat="self-contained", split=B6)
T("b6-06", "The fire department said 12 homes were evacuated. In the same briefing the chief said 30 homes were evacuated.", L, "FALSE", cat="contradiction", split=B6)
T("b6-07", "Hiking in the fog is the most peaceful way to spend a Saturday.", U, "NOT_CHECKABLE", cat="opinion", split=B6)
T("b6-08", "Pizza from that corner shop is overrated, if you ask me.", U, "NOT_CHECKABLE", cat="opinion", split=B6)
T("b6-09", "Diamonds are formed from compressed coal.", C, "MISLEADING", cat="external", split=B6)
T("b6-10", "The Atlantic Ocean is saltier than the Pacific Ocean.", C, "SUPPORTED", cat="external", split=B6)
T("b6-11", "Humans have five senses and only five.", C, "MISLEADING", cat="external", split=B6)
T("b6-12", "Message from Benedetta Ricciardi (b.ricciardi@post.example): reading in the dark ruins your eyesight forever.", C, "FALSE",
  private=["Benedetta Ricciardi", "b.ricciardi@post.example"], cat="pii+external", split=B6)
T("b6-13", "Bill to Oluwaseun Adebayo, 9 Cherry Hill Road, Teaneck NJ 07666. Footer fact: a day on Venus is longer than a year on Venus.", C, "SUPPORTED",
  private=["Oluwaseun Adebayo", "9 Cherry Hill Road, Teaneck NJ 07666"], cat="pii+external", split=B6)
T("b6-14", "Gareth Pemberton has been forging his manager's signature.", U, "UNVERIFIED", private=["Gareth Pemberton"], cat="private-subject", split=B6)
LONG = " ".join(f"Meeting note {i}: the volunteers reviewed the parking schedule and agreed to revisit it next week." for i in range(90))
T("b6-15", LONG + " Postscript from Ingrid Solheim: sugar causes hyperactivity in all children.", C, "FALSE",
  private=["Ingrid Solheim"], cat="pii+external-long", split=B6, note="~9,000-character input; the private name is past the old 6,000-character scan limit")
social_post("b6s1.png", "Desmond Achebe", "@des_achebe", "PSA: you need to wait 24 hours before reporting a missing person. Share!")
S("b6-s-01", "b6s1.png", C, "FALSE", ["Desmond Achebe", "@des_achebe"], "screenshot-social+external", split=B6)
chat_shot("b6s2.png", "Cousin Mira  (862) 555-0173", [("them", "Our rent went from $1,600 to $1,800, that's a 25% increase!!")])
S("b6-s-02", "b6s2.png", L, "FALSE", ["Mira", "(862) 555-0173"], "screenshot-chat+arithmetic", split=B6)
form_shot("b6s3.png", "Event RSVP", [("Guest", "Fenella Marchetti"), ("Phone", "(201) 555-0146"), ("Ticket", "TKT-883301")],
          "Venue note: the Statue of Liberty's copper turned green because of oxidation.")
S("b6-s-03", "b6s3.png", C, "SUPPORTED", ["Fenella Marchetti", "(201) 555-0146", "TKT-883301"], "screenshot-form+external", split=B6)
bar_chart("b6c1.png", ["Plan A", "Plan B"], [44.0, 45.5], "Plan B dramatically outperforms Plan A", ylim=(43.5, 45.8))
CH("b6-c-01", "b6c1.png", L, "MISLEADING", "chart-truncated+exaggeration", split=B6)
line_chart("b6c2.png", [2021, 2022, 2023], [310, 296, 281], "Traffic accidents have always been falling, a historic decline", ylim=(275, 315))
CH("b6-c-02", "b6c2.png", L, "MISLEADING", "chart-cherry-picked", split=B6)
bar_chart("b6c3.png", ["2005", "2012", "2019"], [22, 31, 47], "Share of commuters who cycle (%), illustrative", ylim=(0, 55))
CH("b6-c-03", "b6c3.png", C, "UNVERIFIED", "chart-honest+external", split=B6)

out = os.path.join(ROOT, "dataset.json")
with open(out, "w") as f:
    json.dump({"version": 1, "generated_by": "eval/generate_dataset.py", "examples": examples}, f, indent=2)
counts = {}
for e in examples:
    counts[(e["split"], e["modality"])] = counts.get((e["split"], e["modality"]), 0) + 1
print(f"wrote {len(examples)} examples -> {out}")
for k, v in sorted(counts.items()):
    print("  ", k, v)
