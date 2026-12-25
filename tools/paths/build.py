#!/usr/bin/env python3
"""Builds paths/data.json for Many paths, and checks every quote against its source page.

  python3 build.py            build, checking quotes against the local page cache (fetches what is missing)
  python3 build.py --refresh  fetch every source again first

To add a tradition: add a line to TRADITIONS and its cells to CELLS.
To add a source: add it to SOURCES as id -> (label, link for readers, page to check, kind).
A cell is: stance | note | source id | exact quote.   Stances: y yes, p partly, n no, d disputed inside the tradition.
Closed practices: say what a people publicly say they believe. Never add how a ceremony is done, songs, objects,
sites, or anything a source calls restricted. When unsure, leave it out.
Leave a cell out when nothing has been checked yet. Blank means "not researched", never "no".
"""
import hashlib, html, json, os, re, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get('CACHE', os.path.join(HERE, 'cache'))   # downloaded pages; not kept in the repository
OUT = os.path.join(HERE, '..', '..', 'paths', 'data.json')
SC = 'https://suttacentral.net/'
def sutta(i): return (SC + i + '/en/sujato', SC + 'api/bilarasuttas/' + i + '/sujato')
def ccc(n):
    u = f'http://www.scborromeo.org/ccc/para/{n}.htm'; return (u, u)
def same(u): return (u, u)
EN = 'https://www.encyclopedia.com/environment/encyclopedias-almanacs-transcripts-and-maps/'
EC = 'https://www.everyculture.com/'
WP = 'https://en.wikipedia.org/wiki/'
SEP = 'https://plato.stanford.edu/entries/'
def doi_abs(d): return (f'https://doi.org/{d}', f'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:%22{d}%22&format=json&resultType=core')

# kind: own = the tradition's own text, scholar = scholarship or a field report, tertiary = encyclopedia summary
SOURCES = {
 'ccc279': ('Catechism of the Catholic Church, 279', *ccc(279), 'own'),
 'ccc336': ('Catechism of the Catholic Church, 336', *ccc(336), 'own'),
 'ccc1013': ('Catechism of the Catholic Church, 1013', *ccc(1013), 'own'),
 'ccc1022': ('Catechism of the Catholic Church, 1022', *same('http://www.scborromeo.org/ccc/p123a12.htm'), 'own'),
 'ccc1970': ('Catechism of the Catholic Church, 1970', *ccc(1970), 'own'),
 'ccc2715': ('Catechism of the Catholic Church, 2715', *ccc(2715), 'own'),
 'medit89': ('Vatican letter on Christian meditation, 1989', *same('https://www.vatican.va/roman_curia/congregations/cfaith/documents/rc_con_cfaith_doc_19891015_meditazione-cristiana_en.html'), 'own'),
 'nostra': ('Nostra Aetate, Second Vatican Council, 1965', *same('https://www.vatican.va/archive/hist_councils/ii_vatican_council/documents/vat-ii_decl_19651028_nostra-aetate_en.html'), 'own'),
 'wcf': ('Westminster Confession of Faith', *same('https://www.opc.org/wcf.html'), 'own'),
 'q112': ("Qur'an 112:1", *same('https://quran.com/112/1'), 'own'),
 'q72': ("Qur'an 72:1", *same('https://quran.com/72/1'), 'own'),
 'q23': ("Qur'an 23:100", *same('https://quran.com/23/100'), 'own'),
 'q91': ("Qur'an 91:9", *same('https://quran.com/91/9'), 'own'),
 'q99': ("Qur'an 99:7", *same('https://quran.com/99/7'), 'own'),
 'q4': ("Qur'an 4:36", *same('https://quran.com/4/36'), 'own'),
 'q59': ("Qur'an 59:9", *same('https://quran.com/59/9'), 'own'),
 'sepsufi': ('Stanford Encyclopedia: Mysticism in Arabic and Islamic Philosophy', *same(SEP+'arabic-islamic-mysticism/'), 'scholar'),
 'deut6': ('Deuteronomy 6:4', *same('https://www.mechon-mamre.org/p/pt/pt0506.htm'), 'own'),
 'lev19': ('Leviticus 19:34', *same('https://www.mechon-mamre.org/p/pt/pt0319.htm'), 'own'),
 'jvl': ('Jewish Virtual Library: Afterlife in Judaism', *same('https://www.jewishvirtuallibrary.org/afterlife-in-judaism'), 'tertiary'),
 'jetrans': ('Jewish Encyclopedia: Transmigration of Souls', *same('https://www.jewishencyclopedia.com/articles/14479-transmigration-of-souls'), 'tertiary'),
 'dn1': ('Long Discourses 1, trans. Sujato', *sutta('dn1'), 'own'),
 'dn11': ('Long Discourses 11, trans. Sujato', *sutta('dn11'), 'own'),
 'mn135': ('Middle Discourses 135, trans. Sujato', *sutta('mn135'), 'own'),
 'sn2259': ('Linked Discourses 22.59, trans. Sujato', *sutta('sn22.59'), 'own'),
 'sn5611': ('Linked Discourses 56.11, trans. Sujato', *sutta('sn56.11'), 'own'),
 'snp18': ('Anthology of Discourses 1.8, trans. Sujato', *sutta('snp1.8'), 'own'),
 'ud64': ('Heartfelt Sayings 6.4 (the blind men and the elephant), trans. Sujato', *sutta('ud6.4'), 'own'),
 'sepbuddha': ('Stanford Encyclopedia: Buddha', *same(SEP+'buddha/'), 'scholar'),
 'sepzen': ('Stanford Encyclopedia: Japanese Zen Buddhist Philosophy', *same(SEP+'japanese-zen/'), 'scholar'),
 'seppure': ('Stanford Encyclopedia: Japanese Pure Land Philosophy', *same(SEP+'japanese-pure-land/'), 'scholar'),
 'sepshan': ('Stanford Encyclopedia: Śaṅkara', *same(SEP+'shankara/'), 'scholar'),
 'iepmadhva': ('Internet Encyclopedia of Philosophy: Madhva', *same('https://iep.utm.edu/madhva/'), 'scholar'),
 'sepjain': ('Stanford Encyclopedia: Jaina Philosophy', *same(SEP+'jaina-philosophy/'), 'scholar'),
 'wpjain': ('Wikipedia: Jainism and non-creationism', *same(WP+'Jainism_and_non-creationism'), 'tertiary'),
 'wpsikh': ('Wikipedia: Sikhism', *same(WP+'Sikhism'), 'tertiary'),
 'ttk': ('Tao Te Ching, trans. James Legge', 'https://www.gutenberg.org/ebooks/216', 'https://www.gutenberg.org/cache/epub/216/pg216.txt', 'own'),
 'chuang': ('Zhuangzi, trans. Herbert Giles', 'https://www.gutenberg.org/ebooks/59709', 'https://www.gutenberg.org/cache/epub/59709/pg59709.txt', 'own'),
 'sepdaorel': ('Stanford Encyclopedia: Religious Daoism', *same(SEP+'daoism-religion/'), 'scholar'),
 'sepzhuang': ('Stanford Encyclopedia: Zhuangzi', *same(SEP+'zhuangzi/'), 'scholar'),
 'seplaozi': ('Stanford Encyclopedia: Laozi', *same(SEP+'laozi/'), 'scholar'),
 'wpyor': ('Wikipedia: Yoruba religion', *same(WP+'Yoruba_religion'), 'tertiary'),
 'ecyor': ('Countries and Their Cultures: Yoruba', *same(EC+'Africa-Middle-East/Yoruba-Religion-and-Expressive-Culture.html'), 'tertiary'),
 'enyor': ('Encyclopedia of Religion: Yoruba religion', *same(EN+'yoruba-religion'), 'tertiary'),
 'ennav': ('Encyclopedia of Religion: Navajo religious traditions', *same(EN+'navajo-religious-traditions'), 'tertiary'),
 'ecnav': ('Countries and Their Cultures: Navajo', *same(EC+'North-America/Navajo-Religion-and-Expressive-Culture.html'), 'tertiary'),
 'enlak': ('Encyclopedia of Religion: Lakota religious traditions', *same('https://encyclopedia.com/environment/encyclopedias-almanacs-transcripts-and-maps/lakota-religious-traditions'), 'tertiary'),
 'wplak': ('Wikipedia: Lakota religion', *same(WP+'Lakota_religion'), 'tertiary'),
 'ecteton': ('Countries and Their Cultures: Teton (Lakota)', *same(EC+'North-America/Teton-Religion-and-Expressive-Culture.html'), 'tertiary'),
 'enwarl': ('Encyclopedia of Religion: Warlpiri religion', *same(EN+'warlpiri-religion'), 'tertiary'),
 'ecwarl': ('Countries and Their Cultures: Warlpiri', *same(EC+'Oceania/Warlpiri-Religion-and-Expressive-Culture.html'), 'tertiary'),
 'rb': ('A. R. Radcliffe-Brown, The Andaman Islanders, 1922', 'https://www.gutenberg.org/ebooks/78356', 'https://www.gutenberg.org/cache/epub/78356/pg78356.txt', 'scholar'),
 'ecand': ('Countries and Their Cultures: Andamanese', *same(EC+'South-Asia/Andamanese-Religion-and-Expressive-Culture.html'), 'tertiary'),
 'wphadza': ('Wikipedia: Hadza people', *same(WP+'Hadza_people'), 'tertiary'),
 'critt': ('Culture and Mind project: the Hadza (A. Crittenden)', *same('https://cultureandmind.sites.sheffield.ac.uk/fieldsites/hadza'), 'scholar'),
 'peoples': ('Peoples, Duda & Marlowe 2016, Human Nature', *same('https://pmc.ncbi.nlm.nih.gov/articles/PMC4958132'), 'scholar'),
 'peoplesesm': ('Peoples, Duda & Marlowe 2016, supplement, Table A1a', 'https://link.springer.com/article/10.1007/s12110-016-9260-0', 'https://media.springernature.com/original/springer-static/esm/art%3A10.1007%2Fs12110-016-9260-0/MediaObjects/12110_2016_9260_MOESM1_ESM.pdf', 'scholar'),
 'psju': ('Peaceful Societies: Ju/’hoansi beliefs about the dead (after L. Marshall)', *same('https://peacefulsocieties.uncg.edu/?p=14198'), 'scholar'),
 'csju': ('Katz, Biesele & St. Denis, Healing Makes Our Hearts Happy', *same('https://www.culturalsurvival.org/publications/cultural-survival-quarterly/healing-makes-our-hearts-happy'), 'scholar'),
 'ensan': ('Encyclopedia of Religion: Khoi and San religion', *same(EN+'khoi-and-san-religion'), 'tertiary'),
 'iepaztec': ('Internet Encyclopedia of Philosophy: Aztec Philosophy (J. Maffie)', *same('https://iep.utm.edu/aztec/'), 'scholar'),
 'aeonaz': ('S. Purcell, Life on the slippery Earth, Aeon', *same('https://aeon.co/essays/aztec-moral-philosophy-didnt-expect-anyone-to-be-a-saint'), 'scholar'),
 'wpaz': ('Wikipedia: Aztec religion', *same(WP+'Aztec_religion'), 'tertiary'),
 'eninuit': ('Encyclopedia of Religion: Inuit religious traditions', *same(EN+'inuit-religious-traditions'), 'tertiary'),
 'wpinuit': ('Wikipedia: Inuit religion', *same(WP+'Inuit_religion'), 'tertiary'),
 'eccopper': ('Countries and Their Cultures: Copper Inuit', *same(EC+'North-America/Copper-Eskimo-Religion-and-Expressive-Culture.html'), 'tertiary'),
 'ashoka': ('Ashoka, rock edict 13 (Livius translation)', *same('https://www.livius.org/sources/content/ashoka-s-rock-edicts/'), 'own'),
 'wpbarlaam': ('Wikipedia: Barlaam and Josaphat', *same(WP+'Barlaam_and_Josaphat'), 'tertiary'),
 'wpblackelk': ('Wikipedia: Black Elk', *same(WP+'Black_Elk'), 'tertiary'),
 'curry': ('Curry, Mullins & Whitehouse 2019, Current Anthropology', 'https://doi.org/10.1086/701478', 'https://ora.ox.ac.uk/objects/uuid:8dd8d82d-3829-4857-bcf4-eebf196d11be/files/r3r074t925', 'scholar'),
 'hrafasc': ('Human Relations Area Files: Altered States of Consciousness', *same('https://hraf.yale.edu/ehc/summaries/altered-states-of-consciousness'), 'scholar'),
 'watts': ('Watts et al. 2015, Proceedings of the Royal Society B', *same('https://pmc.ncbi.nlm.nih.gov/articles/PMC4375858'), 'scholar'),
 'retract': ('Retraction Watch on Whitehouse et al. 2019', *same('https://retractionwatch.com/2021/07/07/critique-topples-nature-paper-on-belief-in-gods/'), 'scholar'),
 'chen': ('Zhuo Chen 2011, thesis on 139 Chinese Buddhist monks and nuns', 'https://scholar.utc.edu/theses/55', 'https://typeset.io/pdf/common-core-thesis-and-a-qualitative-and-quantitative-5dxg27j577.pdf', 'scholar'),
 'sepmyst': ('Stanford Encyclopedia: Mysticism', *same(SEP+'mysticism/'), 'scholar'),
 'seplural': ('Stanford Encyclopedia: Religious Pluralism', *same(SEP+'religious-pluralism/'), 'scholar'),
 'iepgold': ('Internet Encyclopedia of Philosophy: The Golden Rule', *same('https://iep.utm.edu/goldrule'), 'scholar'),
 'nichols': ('Nichols et al. 2018, Cognitive Science', *doi_abs('10.1111/cogs.12590'), 'scholar'),
 'gebauer': ('Gebauer et al. 2018, Psychological Science', *doi_abs('10.1177/0956797618764621'), 'scholar'),
 'goldberg': ('Goldberg et al. 2022, Psychotherapy Research', *doi_abs('10.1080/10503307.2021.1933646'), 'scholar'),
 'purz': ('Purzycki et al. 2016, Nature', *doi_abs('10.1038/nature16980'), 'scholar'),
 'lang': ('Lang et al. 2019, Proceedings of the Royal Society B', *doi_abs('10.1098/rspb.2019.0202'), 'scholar'),
 'harv': ('Harvard School of Public Health on Balboni et al. 2022, JAMA', *same('https://www.hsph.harvard.edu/news/press-releases/spirituality-better-health-outcomes-patient-care/'), 'scholar'),
 'willard': ('Willard & Russell-Wilks 2025, Religion, Brain & Behavior', 'https://doi.org/10.1080/2153599X.2025.2584792', 'https://bura.brunel.ac.uk/bitstream/2438/32248/6/FullText.pdf', 'scholar'),
 'ccc2015': ('Catechism of the Catholic Church, 2015', *ccc(2015), 'own'),
 'oxherd': ('Encyclopedia of Buddhism: Oxherding pictures', *same('https://encyclopedia.com/religion/encyclopedias-almanacs-transcripts-and-maps/oxherding-pictures'), 'tertiary'),
 'awe': ('Anderson et al. 2020, Journal of Personality', 'https://doi.org/10.1111/jopy.12524', 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=EXT_ID:31705660&format=json&resultType=core', 'scholar'),
 'protocols': ('Protocols for Native American Archival Materials', *same('https://www2.nau.edu/libnap-p/protocols.html'), 'own'),
 'gallup': ('Gallup, May 2025', *same('https://news.gallup.com/poll/692738/paranormal-phenomena-met-skepticism.aspx'), 'scholar'),
}

QUESTIONS = [
 ('creator', 'One creator', 'Is there one supreme maker or source of everything?'),
 ('unseen', 'Unseen beings', 'Do gods, spirits, angels or ancestors act in the world?'),
 ('survives', 'Outlasts death', 'Does something of a person outlast death?'),
 ('rebirth', 'Born again', 'Do people come back into this world in another life?'),
 ('self', 'Lasting self', 'Is there an enduring self or soul?'),
 ('reckoning', 'Acts return', 'Do your acts come back to you by more than human justice?'),
 ('care', 'Care beyond kin', 'Do you owe care to those outside your own family or people?'),
 ('ego', 'Loosen the ego', 'Should self-centredness be loosened or let go?'),
 ('direct', 'Direct contact', 'Can practice bring direct contact with the sacred or ultimate?'),
 ('mistaken', 'Veiled sight', 'Is our ordinary way of seeing the world mistaken or veiled?'),
]

# world = a group of traditions with known contact inside it. See CONTACTS.
WORLDS = [('eurasia', 'Eurasian web'), ('westafrica', 'West Africa'), ('eastafrica', 'East Africa'), ('southafrica', 'Southern Africa'),
          ('andaman', 'Andaman Islands'), ('australia', 'Central Australia'), ('arctic', 'Arctic'), ('namerica', 'North America'), ('mesoamerica', 'Mesoamerica')]

# id: (name, family, world, goal kinds, the goal in one line, source, quote)
# goal kinds: truth, change, live, contact
TRADITIONS = {
 'catholic': ('Catholic Christianity', 'Christianity', 'eurasia', ['contact', 'live'], 'Communion with God, now and after death.', 'ccc1022', "At the evening of life, we shall be judged on our love."),
 'reformed': ('Reformed Protestantism', 'Christianity', 'eurasia', ['contact', 'live'], 'To be made right with God by grace, not by effort.', 'wcf', "without which no man shall see the Lord"),
 'judaism': ('Judaism', 'Judaism', 'eurasia', ['live', 'contact'], 'To love God and keep the covenant in daily life.', 'deut6', "And thou shalt love the LORD thy God with all thy heart"),
 'sunni': ('Sunni Islam', 'Islam', 'eurasia', ['live', 'contact'], 'To worship God alone and purify the soul before judgment.', 'q91', "Successful indeed is the one who purifies their soul"),
 'sufi': ('Sufism', 'Islam', 'eurasia', ['contact', 'change'], 'Union with God, by way of a purified heart.', 'sepsufi', "it is the spiritual realization of God within the soul that leads to union with God"),
 'theravada': ('Theravada Buddhism', 'Buddhism', 'eurasia', ['change', 'truth'], 'The end of suffering, by seeing how things are.', 'sn5611', "leads to peace, direct knowledge, awakening, and extinguishment"),
 'zen': ('Zen Buddhism', 'Buddhism', 'eurasia', ['truth', 'change'], 'Awakening that shows in ordinary life.', 'sepzen', "seeing into one’s nature"),
 'pureland': ('Pure Land Buddhism', 'Buddhism', 'eurasia', ['change', 'contact'], 'Birth in Amida Buddha’s land, where awakening is assured.', 'seppure', "leads all beings to enlightenment by enabling them to be born into his buddha-field"),
 'advaita': ('Advaita Vedanta', 'Hinduism', 'eurasia', ['truth', 'change'], 'To know that the self and ultimate reality are one.', 'sepshan', "a direct liberating recognition of nonduality"),
 'dvaita': ('Dvaita Vedanta', 'Hinduism', 'eurasia', ['contact', 'truth'], 'To know God as the reality on which everything else depends.', 'iepmadhva', "Although dependent reality would not exist apart from brahman’s will"),
 'jain': ('Jainism', 'Jainism', 'eurasia', ['change', 'truth'], 'To free the soul from karma through non-harm and discipline.', 'sepjain', "individuals aim at freeing themselves from the infinite cycle of painful rebirths"),
 'sikh': ('Sikhism', 'Sikhism', 'eurasia', ['contact', 'live'], 'To remember God, serve others and overcome ego.', 'wpsikh', "faith and meditation in the name of the one creator"),
 'daoist': ('Daoism', 'Daoism', 'eurasia', ['live', 'change'], 'To live in accord with the Way.', 'sepdaorel', "climb all the way up to the Way"),
 'yoruba': ('Yoruba religion', 'Yoruba', 'westafrica', ['live', 'contact'], 'Good character, in balance with one’s destiny, the ancestors and the orisha.', 'wpyor', "the quest to improve one's \"Ìwà\" (character, behaviour)"),
 'hadza': ('Hadza', 'Hadza', 'eastafrica', [], 'No stated goal found in the sources checked.', 'critt', "The Hadza have been described as a population with little or no religion."),
 'ju': ('Ju/’hoansi (!Kung)', 'San', 'southafrica', ['contact', 'live'], 'Healing for the whole community, drawn from the spirit world.', 'csju', "to provide healing on behalf of the community"),
 'andamanese': ('Andaman Islanders', 'Andamanese', 'andaman', ['live'], 'No stated goal found. Right relations with spirits, weather and food are kept by ritual rules.', 'ecand', "Restriction of movement"),
 'warlpiri': ('Warlpiri', 'Aboriginal Australian', 'australia', ['live', 'contact'], 'To keep the ancestral law and country alive by enacting it.', 'enwarl', "humans in specific kin formations have the responsibility to reproduce and maintain it"),
 'inuit': ('Inuit', 'Inuit', 'arctic', ['live'], 'To live safely among powerful beings by keeping the rules.', 'wpinuit', "We don't believe. We fear."),
 'dine': ('Diné (Navajo)', 'Diné', 'namerica', ['live'], 'Hózhó: to live to old age in beauty, harmony and balance.', 'ennav', "and to die of old age"),
 'lakota': ('Lakota', 'Lakota', 'namerica', ['contact', 'live'], 'To live as a good relative of everything that is.', 'wplak', "having reciprocal obligations and responsibilities to one another"),
 'nahua': ('Nahua (Aztec)', 'Nahua', 'mesoamerica', ['live'], 'To keep one’s balance, and the world’s, on a slippery earth.', 'iepaztec', "How can we maintain our balance while walking upon the slippery earth?"),
}

CELLS = {
'catholic': """
creator|y|God is the maker of everything there is.|ccc279|God the Father almighty is "Creator of heaven and earth"
unseen|y|Angels and saints watch over people.|ccc336|Beside each believer stands an angel as protector and shepherd leading him to life.
survives|y|The soul is judged at death. Bodily resurrection comes later.|ccc1022|Each man receives his eternal retribution in his immortal soul at the very moment of his death
rebirth|n|One life, then judgment.|ccc1013|we shall not return to other earthly lives
self|y|Even union with God never dissolves the person.|medit89|an absorbing of the human self into the divine self is never possible
reckoning|y|Heaven, purification or damnation follows from faith and works.|ccc1022|each will be rewarded immediately after death in accordance with his works and faith
care|y|The Golden Rule, and love as Jesus loved.|ccc1970|Whatever you wish that men would do to you, do so to them
ego|y|Contemplation is described as giving up self.|ccc2715|This focus on Jesus is a renunciation of self.
direct|y|Contemplative prayer is a direct regard between a person and God.|ccc2715|"I look at him and he looks at me"
mistaken|p|Sight is dimmed and can be healed, but the created world is real.|ccc2715|illumines the eyes of our heart and teaches us to see everything in the light of his truth""",
'reformed': """
creator|y|One God, who made and governs all.|wcf|There is but one only, living, and true God
unseen|y|Angels, faithful and fallen, are real.|wcf|not only the apostate angels shall be judged
survives|y|Souls do not sleep after death.|wcf|their souls, which neither die nor sleep, having an immortal subsistence
rebirth|n|Only two destinations follow death.|wcf|Besides these two places, for souls separated from their bodies, the Scripture acknowledgeth none.
self|y|The soul is immortal by nature.|wcf|having an immortal subsistence
reckoning|y|Everyone is judged, though good works cannot earn salvation.|wcf|to give an account of their thoughts, words, and deeds
ego|y|Selfish desires are weakened over a lifetime, by God’s work rather than one’s own.|wcf|the several lusts thereof are more and more weakened and mortified""",
'judaism': """
creator|y|The central declaration of faith.|deut6|the LORD our God, the LORD is one
survives|y|Always affirmed, but in many forms that were never settled.|jvl|Judaism has always maintained a belief in an afterlife
rebirth|d|Rejected by Saadia, later embraced in Kabbalah.|jetrans|This doctrine was foreign to Judaism until about the eighth century
self|p|Immortal soul and bodily resurrection stand side by side.|jvl|no generally accepted theological system exists concerning their interrelationship
reckoning|y|Resurrection to life or to disgrace, in Daniel.|jvl|some to everlasting life, and some to reproaches and everlasting abhorrence
care|y|Love extends to the resident stranger.|lev19|thou shalt love him as thyself; for ye were strangers in the land of Egypt""",
'sunni': """
creator|y|God is absolutely one.|q112|He is Allah—One
unseen|y|Jinn and angels are part of creation.|q72|a group of jinn listened
survives|y|The dead wait behind a barrier until resurrection.|q23|there is a barrier behind them until the Day they are resurrected
rebirth|n|The dead ask to go back and are refused.|q23|It is only a ˹useless˺ appeal they make.
self|y|Each soul is purified or corrupted.|q91|Successful indeed is the one who purifies their soul
reckoning|y|Nothing done is lost, however small.|q99|whoever does an atom’s weight of good will see it
care|y|Kindness reaches near and distant neighbours, the poor and travellers.|q4|near and distant neighbours
ego|y|Success is being saved from one’s own selfishness.|q59|whoever is saved from the selfishness of their own souls
direct|d|Mystical claims have been both defended and attacked by jurists.|sepsufi|bringing legitimacy to mystical doctrine despite the attacks of orthodox jurists""",
'sufi': """
creator|y|God is in everything, but everything is not God.|sepsufi|even though God dwells in things, but the world “is not” in God
direct|y|The point of the path.|sepsufi|it is the spiritual realization of God within the soul that leads to union with God
ego|p|The path runs through inner purification and discipline.|sepsufi|which includes inner purification and asceticism
mistaken|y|The visible world is made of signs that must be read inward.|sepsufi|the entire cosmos represents signs""",
'theravada': """
creator|n|A god who believes he made everyone is mistaken: he only arrived first.|dn1|These beings were created by me!
unseen|y|Many gods exist. They are mortal, and not the way out.|dn11|‘But respectable sirs, where is that divinity now?’
survives|p|The process continues, but no soul travels.|sepbuddha|These ensure future rebirth
rebirth|y|Rebirth is part of what suffering means.|sn5611|Rebirth is suffering
self|n|Nothing in experience is a self.|sn2259|This is not mine, I am not this, this is not my self.
reckoning|y|Karma works without a judge.|mn135|sentient beings are the owners of their deeds and heir to their deeds
care|y|Boundless love for every creature.|snp18|so too for all creatures
ego|y|“I” and “mine” are the root of the trouble.|sepbuddha|the conceit that there is an ‘I’ and a ‘mine’
direct|y|Practice leads to direct knowledge. It is knowledge of how things are, not of a god.|sn5611|which gives vision and knowledge, and leads to peace, direct knowledge, awakening, and extinguishment
mistaken|y|Suffering starts with ignorance about what we are.|sepbuddha|ignorance about our identity that is responsible for suffering""",
'zen': """
care|y|Wisdom that lacks compassion is not awakening.|sepzen|the embodiment of wisdom and compassion
ego|y|The koan is built to break ego-consciousness.|sepzen|breaking through the barrier of ego-consciousness
direct|y|Seeing into one’s nature is an event, not a belief.|sepzen|an initial satori experience
mistaken|y|Dividing the world into this and that is itself the delusion.|sepzen|discriminatory knowledge of any kind is delusory/illusory in nature""",
'pureland': """
unseen|y|Amida Buddha acts to save every being.|seppure|his own compassionate working actively reaches each being
survives|y|Those who call on Amida are born in his land after death.|seppure|attaining birth in buddha-fields in other regions of the cosmos
rebirth|y|Beings circle through lives until freed.|seppure|liberation from samsaric existence
reckoning|y|Karma holds, and Amida’s merit can outweigh it.|seppure|good acts hold the power to counteract the effects of evil deeds
care|y|The vow is for all living things, whatever their merit.|seppure|his compassionate vow to liberate all living things
direct|n|In our condition, awakening by one’s own practice is out of reach.|seppure|in our present condition are virtually impossible to accomplish""",
'advaita': """
creator|p|God projects the universe, but at the deepest level God, world and self are one.|sepshan|there is only numerical identity between the individual and īśvara
survives|y|The cycle continues until liberation.|sepshan|frees one from the beginningless karmic cycle of death, rebirth, and suffering
rebirth|y|It ends with knowledge.|sepshan|beginningless karmic cycle of death, rebirth, and suffering
self|y|The true self is not personal. It is ultimate reality.|sepshan|is pure non-intentional consciousness
reckoning|y|Karma binds until ignorance ends.|sepshan|beginningless karmic cycle
care|y|Compassion is a requirement for the knowledge to take hold.|sepshan|acceptance, truthfulness, compassion, and benevolence
ego|y|The sense of “I” is taken apart as unreal.|sepshan|deconstructs the I-sense and knower-ship as unreal
direct|y|Liberation is a recognition, not a belief.|sepshan|a direct liberating recognition of nonduality
mistaken|y|We lay a false self over the real one.|sepshan|negates the error of superimposition""",
'dvaita': """
creator|y|Everything depends on God’s will.|iepmadhva|dependent reality would not exist apart from brahman’s will
self|y|Souls are real, many and never identical with God.|iepmadhva|a fundamental difference between the human soul or atman and the ultimate reality
mistaken|n|Ordinary perception is right: we differ from each other and from God.|iepmadhva|this would contradict ordinary perception, which tells us that we are different both from one another and from God""",
'jain': """
creator|n|The universe was never made. It has always been.|wpjain|Jainism does not support belief in a creator deity
survives|y|The soul goes on to further lives.|sepjain|the infinite cycle of painful rebirths
rebirth|y|Until all karma is shed.|sepjain|the infinite cycle of painful rebirths
self|y|Every living being is a permanent self.|sepjain|permanent divine-like self
reckoning|y|Karma is a kind of matter that sticks to the soul.|sepjain|disentangle the self and karmic matter
care|y|Non-harm extends to microscopic life.|sepjain|not drinking non-filtered water containing microscopic forms of life
ego|y|Freedom comes through self-mastery and non-attachment.|sepjain|non-violence, non-absolutism and non-attachment
direct|y|A purified self knows everything without obstruction.|sepjain|until she becomes the unobstructed consciousness she essentially is
mistaken|y|What we see is obstructed by karma.|sepjain|clear her self from all the obstructions she currently experiences""",
'sikh': """
creator|y|One God, maker of all and present in all.|wpsikh|Sikhs believe that only one God exists
rebirth|y|The aim is to leave the cycle.|wpsikh|liberation from the cycles of reincarnation
survives|y|The cycle continues past death.|wpsikh|Sikhs accept reincarnation and karma concepts
reckoning|y|Karma, held within God’s grace.|wpsikh|Sikhs accept reincarnation and karma concepts
care|y|All humankind is one and equal. Service follows.|wpsikh|the divine unity and equality of all humankind
ego|y|Egotism is the root problem.|wpsikh|the devotee overcomes egotism
mistaken|p|Illusion is a frequent theme, without the full non-dual view.|wpsikh|the Gurus did not teach a radical nondualism""",
'daoist': """
creator|p|The Way is the source, but not a person who made things.|ttk|it is the Originator of heaven and earth
unseen|y|Religious Daoism has a large pantheon. Laozi himself is one of its gods.|seplaozi|In religious Daoism, Laozi is revered as a supreme deity.
survives|d|Some seek immortality. Zhuangzi’s sage is indifferent to it.|sepdaorel|knew nothing of loving life, knew nothing of hating death
care|y|Be good to those who are not good to you.|ttk|to those who are not good (to me), I am also good
ego|y|The sage shines by not showing off.|ttk|He is free from self-display, and therefore he shines
direct|y|“Sitting and forgetting” ends in oneness with the infinite.|chuang|I have freed myself from my body
mistaken|y|We may be dreaming, and waking may be another dream.|sepzhuang|When we dream, we don’t know it as a dream""",
'yoruba': """
creator|y|Olódùmarè is the source of all, but distant.|wpyor|the Supreme Being and the ultimate source of all creation
unseen|y|Orisha, ancestors and other powers are active every day.|enyor|there are 401
survives|y|The dead become ancestors, who influence the living.|ecyor|As ancestors, the dead influence the living
rebirth|y|Usually within the family. Babatunde means “father returns”.|ecyor|or is reincarnated
self|p|A person has several souls, not one.|ecyor|multiple soul
reckoning|p|A good realm awaits those who do good.|wpyor|the spiritual realm of those who do good and beneficial things
direct|y|Gods may possess the living. Possession is also used in healing.|ecyor|curing is as dependent on possession""",
'hadza': """
creator|n|Coded as having no high god, though Haine and Ishoko (moon and sun) receive prayers.|peoplesesm|9 Hadza 1, 10 1 0 0 0 0 0 0
unseen|p|Prayers go to the sun or moon during hunts.|wphadza|They offer prayers to Ishoko (the Sun) or to Haine (the moon) during hunts
survives|d|The sources conflict. One report says they expect to go to Ishoko at death. Marlowe’s data says there is no afterlife belief.|wphadza|it has been claimed that they do not believe in an afterlife
direct|n|No shamans, mediums or religious leaders.|critt|There are no shamans or medicine men or women""",
'ju': """
creator|y|A great god in the eastern sky, who sends both good and harm.|psju|lived with the great god Gao!na in the eastern sky
unseen|y|The dead come to earth and meddle.|psju|causing accidents and sickness
survives|y|All the dead go to live with the god.|psju|they all became //Gauwasi
reckoning|p|Goodness does not affect your afterlife. But illness is often traced to someone’s wrongdoing.|psju|did not make distinctions between good and bad individuals when they died
direct|y|In the healing dance, healers leave the body and visit God’s village.|csju|the healers must travel to God’s village""",
'andamanese': """
creator|n|An early writer called Puluga a supreme being who punished sin. Later fieldwork found nobody who believed it.|rb|I was unable to meet with a single native who believed that such actions as the murder of one man by another, or adultery, aroused the anger of Puluga
unseen|y|Spirits live in forest, sea and sky.|rb|the latter live in the forest
survives|y|The dead become spirits.|rb|When an Andamanese man or woman dies he or she becomes a spirit
rebirth|y|Reported for the Onge: ancestors become children.|ecand|Thus the spirits of the ancestors become the children of the Ongees.
reckoning|p|Breaking a ritual rule brings storms or illness. Murder does not anger Puluga.|rb|The only actions at which Puluga is angry are those purely ritual offences
direct|y|Specialists travel to the spirit world and back.|ecand|to navigate to and from the spirit world""",
'warlpiri': """
creator|p|Many ancestral beings made the land and the law. There is no single maker.|ecwarl|all by the ancestral heroes
unseen|y|Ancestral beings, human and more than human, are part of the living world.|ecwarl|These beings, at once both human and nonhuman
survives|p|The person dissolves. The spirit goes back to the ancestors.|ecwarl|The individual personality dissolves with death but the spirit returns to the ancestral spirit world.
self|p|A spirit lasts, but the individual does not.|ecwarl|The individual personality dissolves with death
direct|y|The ancestral world can be met in dreams. What is met there is not for this page.|enwarl|When asleep, dreamers may have a dream in which they""",
'inuit': """
creator|n|Powerful beings rule sea, air and moon. None of them made everything.|peoplesesm|124 Copper Eskimo 1, 28, 42–46 1 1 1 1 0 1 0
unseen|y|Animals, places and even sleep have an inner person.|eninuit|Lakes, currents, mountains, and stars all had their own inua
survives|y|Ideas of the afterworld were vague, but fear of ghosts was not.|eccopper|there was a definite belief in and fear of ghosts of the recently deceased
rebirth|p|A dead person’s name lives on in a child.|eninuit|the deceased lived on in the child
self|p|A person has two souls and a name.|wpinuit|a human has two souls
reckoning|y|Breaking a taboo can bring hunger on everyone.|eninuit|the whole community would suffer
direct|y|A visionary experience makes a shaman.|eccopper|Some sort of visionary experience was needed to qualify as a shaman""",
'dine': """
creator|p|Changing Woman made the Diné, but creation is the work of many Holy People.|ennav|She also created the Din
unseen|y|Holy People are the inner forms of natural things.|ennav|the Holy People who are the inner forms and controlling agents of natural phenomena
survives|p|The afterworld is vague and not a hope. This is a subject many prefer not to discuss.|ecnav|varied from individual to individual
self|p|A wind enters at birth and guides the person.|ennav|that enters at birth and guides the individual
reckoning|p|Wrongdoing brings illness in this life, not judgment in the next.|ecnav|There was no concept of rewards and punishments for deeds done in this life
care|y|Kinship reaches to animals, plants and the earth.|ennav|a reciprocal relationship of kinship with the surrounding environment and the universe
direct|p|Harmony with the Holy People is restored through ceremony. How is left out here on purpose.|ecnav|being in harmony with the supernatural powers""",
'lakota': """
creator|d|Wakan Tanka: some say a personal God, others the sum of everything sacred.|wplak|the sum of all that was considered mysterious, powerful, or sacred
unseen|y|Spirits help those who seek them.|enlak|communicate with the spirits
survives|y|A part of the person lives on after the body.|wplak|is believed to live on after bodily death
rebirth|y|One of a person’s four souls may enter a newborn.|ecteton|thus this constitutes a reincarnation system
self|p|A person has several souls, which do not die.|wplak|and are therefore immortal
reckoning|p|In one account, an old woman lets only the worthy cross.|wplak|only permits the worthy to pass
care|y|Everything alive is a relative.|wplak|all life-forms as thought to be related
ego|p|Holy people intercede through self-denial.|ecteton|through prayer and self-abnegation
direct|y|People may seek understanding from the spirits, with a holy person’s guidance. How is left out here on purpose.|enlak|attempt to gain knowledge, strength, and understanding""",
'nahua': """
creator|p|Teotl is a sacred energy that everything is, not someone who made it.|iepaztec|teotl is identical with everything and everything is identical with teotl
unseen|y|A large pantheon, understood by some as faces of one power.|wpaz|a large pantheon of lesser gods
survives|y|One of three souls goes on.|iepaztec|goes beyond after death
self|p|A person is a meeting of three forces.|iepaztec|Every human is the living center and confluence of
reckoning|p|How you died, more than how you lived, decided where you went. Imbalance did bring misfortune in life.|wpaz|Souls of people who died from less glorious causes would go to Mictlan
care|p|Becoming fully human takes other people.|iepaztec|need the company of others in order to become genuine human beings
mistaken|y|Life is dreamlike: not unreal, but misread.|iepaztec|everything earthly is dreamlike""",
}

# families it came from, families it reached, when, what happened, why it matters, source, quote
CONTACTS = [
 (['Buddhism'], ['Christianity', 'Judaism'], 'About 256 BCE', 'Ashoka’s edict claims his dhamma reached the Greek kingdoms, including Egypt.', 'Indian ideas could have reached the Mediterranean long before Christianity. The edict is a claim by the sender; it doesn’t show anyone was persuaded.', 'ashoka', 'where the four kings named Ptolemy, Antigonus, Magas and Alexander rule'),
 (['Buddhism'], ['Christianity', 'Islam'], '700s to 1500s', 'The Buddha’s life story travelled through Manichaean, Arabic and Georgian versions and became the tale of two Christian saints, Barlaam and Josaphat.', 'For centuries Catholics honoured a retold Buddha without knowing it.', 'wpbarlaam', 'Barlaam and Josaphat were included in earlier editions of the Roman Martyrology'),
 (['Buddhism'], ['Daoism'], 'From the first millennium', 'Daoism and Chinese Buddhism grew into each other. Daoist monasteries were modelled on Buddhist ones.', 'Zen and Daoism agreeing is not independent evidence.', 'sepzhuang', 'borrowing models of monasteries, monks, and nuns from Buddhism'),
 (['Islam'], ['Judaism'], 'About the 700s', 'Belief in rebirth is reported to have entered some Jewish groups under Muslim mystical influence.', 'A belief can be borrowed from a neighbour whose mainstream rejects it. The source is from the early 1900s, so check it against newer work.', 'jetrans', 'under the influence of the Mohammedan mystics'),
 (['Islam', 'Christianity'], ['Yoruba'], '1600s to 1800s', 'Islam arrived from the north, then Christianity from the south.', 'Most written accounts of Yoruba belief came later, so its supreme God may be partly described in borrowed terms.', 'ecyor', 'Islam came from the north in the seventeenth or eighteenth century'),
 (['Christianity'], ['Nahua'], '1500s', 'Nearly everything written about Nahua thought was recorded by, or for, Catholic priests after the conquest.', 'Its likeness to Christian ideas may come from the people writing it down.', 'aeonaz', 'our main sources of knowledge derive from records made by Catholic priests'),
 (['Christianity'], ['Lakota'], 'From the late 1800s', 'Black Elk, the best-known Lakota holy man, became a Catholic.', 'The most-read account of Lakota religion comes from someone who knew both.', 'wpblackelk', 'Conversion to Catholicism'),
 (['Christianity'], ['Inuit'], '1500s onward', 'The famous line “We don’t believe. We fear” comes from a shaman who already knew missionaries.', 'Even classic field quotes may not be free of contact.', 'wpinuit', 'was under the influence of Christian missionaries'),
 (['Christianity'], ['Andamanese'], '1800s to 1922', 'E. H. Man reported a Supreme Being who punished sin. Radcliffe-Brown asked again and found nobody who believed it.', 'The clearest case here of an observer finding their own religion in someone else’s.', 'rb', 'I was unable to meet with a single native who believed that such actions as the murder of one man by another, or adultery, aroused the anger of Puluga'),
 (['Christianity'], ['Buddhism'], '1965', 'The Second Vatican Council speaks of Buddhism with respect.', 'The Catholic Church’s own official view of what it shares with Buddhism.', 'nostra', 'Buddhism, in its various forms, realizes the radical insufficiency of this changeable world'),
]

PAIR = {'a': 'catholic', 'b': 'theravada'}

# Candidate universals. verdict: strong, common, contested, no
UNIVERSALS = [
 dict(id='cooperate', verdict='strong', title='Helping, fairness, courage and respect are good', q='care',
  big='961 of 962', bigl='moral judgments, from 60 societies, called cooperation good',
  body='The best-supported shared moral ground found so far. Researchers looked for seven kinds of cooperation, such as helping kin, returning favours and respecting property. The one exception was on Chuuk, where stealing openly was admired as bravery.',
  limit='It is about helping within a group. The step from “my people” to “everyone” is much less universal. The study’s authors also say their source material was not collected to test this.',
  src='curry', quote='In 961 out of 962 observations (99.9%), cooperative behavior had a positive moral valence.'),
 dict(id='alive', verdict='strong', title='The world is full of more persons than people', q='unseen',
  big='33 of 33', bigl='hunter-gatherer societies saw life or intention in natural things',
  body='The study reconstructs this as the oldest religious trait, older than belief in an afterlife or in high gods.',
  limit='It shows that people in all 33 societies saw the world this way. It cannot show whether they are right.',
  src='peoples', quote='Results indicate that the oldest trait of religion, present in the most recent common ancestor of present-day hunter-gatherers, was animism'),
 dict(id='altered', verdict='strong', title='Other states of mind matter, and can be entered on purpose', q='direct',
  big='90%', bigl='of 488 societies had an accepted trance practice or belief',
  body='Trance, visions, fasting, dance and stillness are used almost everywhere to reach what ordinary attention does not.',
  limit='A shared nervous system would produce this too. What people meet in these states differs: God, spirits, animals, or nothing at all.',
  src='hrafasc', quote='In one cross-cultural survey of 488 societies, 90% had some kind of cultural trance behavior or belief'),
 dict(id='death', verdict='common', title='Something of us outlasts death', q='survives',
  big='26 of 33', bigl='hunter-gatherer societies believed it',
  body='Very common, not universal. Seven societies in the sample were recorded without it: Hadza, Mbuti, Aka, Agta, Slave, Siriono and Botocudo.',
  limit='What survives varies: a whole person, a shadow, a name, or a process with nobody in it. For the Hadza, the sources contradict each other.',
  src='peoples', quote='Belief in an afterlife and shamanism are present among 79% of sample societies'),
 dict(id='mystic', verdict='contested', title='At the summit, all mystics meet the same thing', q='direct',
  big='139', bigl='Chinese Buddhist monks and nuns fitted a scale of mystical experience meant for all cultures',
  body='The claim closest to “many paths, one summit”. Supporters point to the same reported features across faiths: unity, a sense of certainty, and words failing.',
  limit='Critics answer that culture shapes the experience itself, not just the telling. Brain studies also find different patterns for different practices. And a questionnaire about oneness tends to find oneness.',
  src='sepmyst', quote='neuroscientists have found different patterns of activity in the brain for different types of mystical experiences and meditative practices'),
 dict(id='ego', verdict='contested', title='The grip of the ego should be loosened', q='ego',
  big='10 of 11', bigl='traditions where it was found belong to one web of contact',
  body='This is the heart of what Catholicism, Buddhism, Hinduism, Sufism and Daoism share. But those traditions grew up over centuries with contact between them. Outside that web, only a partial match has turned up so far, in Lakota self-denial.',
  limit='Many cells here are blank, so this may be a gap in the reading and not in the world. It is the best question to research next.',
  src='ccc2715', quote='This focus on Jesus is a renunciation of self.'),
 dict(id='creator', verdict='no', title='There is one creator God', q='creator',
  big='13 of 33', bigl='hunter-gatherer societies had a high god, and 5 had one who was active in human affairs',
  body='Not universal. Buddhism and Jainism deny a creator, and in many small-scale societies the question does not come up.',
  limit='That doesn’t make it false. It means agreement can’t be used as evidence for it.',
  src='peoples', quote='Only 39% of sample societies have the trait “high gods,” and even fewer (15%) have active high gods'),
 dict(id='judge', verdict='no', title='The good are rewarded after death and the bad punished', q='reckoning',
  big='96', bigl='Austronesian cultures compared: moral high gods came after complex societies, not before',
  body='The Diné, the Ju/’hoansi and the Nahua describe an afterlife that ignores how you behaved. The wider idea, that wrongdoing has unseen consequences, is far more common.',
  limit='The history is still argued over. A well-known 2019 paper in Nature on moralizing gods was retracted in 2021 over how it treated missing data.',
  src='watts', quote='We find evidence that broad supernatural punishment drives political complexity, whereas MHGs follow political complexity.'),
]

# The four summits. Each keeps its own meaning of "up".
SUMMITS = [
 dict(id='truth', name='Truth about reality', up='Beliefs that get closer to how things really are.',
  measure='Do independent paths arrive at the same specific claim, and does the claim predict anything we can check?',
  found='The biggest claims contradict each other. There is a creator or there isn’t. You have a lasting self or you don’t. At least some paths must be wrong about these, or be talking about different things.',
  src='seplural', quote='the differences of belief between (and within) the traditions are legion'),
 dict(id='change', name='Inner transformation', up='Less self-centredness, less fear, more freedom.',
  measure='Follow people over time. Does more practice bring more of the change the path promises, compared with people who don’t practise?',
  found='The path does not always lead where its map says. Tibetan monks who most strongly denied a lasting self feared death more than any other group studied. In two experiments, yoga and meditation raised self-enhancement instead of quieting the ego.',
  src='nichols', quote='Monastic Tibetan Buddhists showed significantly greater fear of death than any other group.'),
 dict(id='live', name='How to live', up='People, and those around them, live better and treat each other better.',
  measure='Generosity to strangers, health, and harm. Count those who leave or get hurt, not only those who succeed.',
  found='The best-measured summit. Across 15 societies, belief in a watching, punishing god went with sharing more with distant fellow believers. Results for outsiders varied from place to place. Attending services goes with longer life, though people who attend may differ in other ways.',
  src='lang', quote='higher ratings of gods as monitoring and punishing predicted decreased local favouritism (RAGs) and increased resource-sharing with distant co-religionists (DGs)'),
 dict(id='contact', name='Contact with something beyond', up='Real communication with something that isn’t us.',
  measure='Does a person come back with information they could not otherwise have had, written down before it is checked?',
  found='Almost every tradition here claims it. This map can’t test it. That is the job of the companion project on how to study unexplained experiences, and its results have a place to plug in here.',
  src='ud64', quote='To some of the blind people he showed the elephant’s head'),
]

# The working answer to "what is at the top?", and what traditions say for and against it.
VIEW = [
 dict(t='Catholic: the climb never ends', b='The Catechism borrows a line from Gregory of Nyssa, a bishop of the 300s. Arriving is another beginning, and the wanting doesn’t stop.', src='ccc2015', quote='He who climbs never stops going from beginning to beginning, through beginnings that have no end.'),
 dict(t='Zen: the last picture is a street', b='A famous set of ten drawings follows a boy looking for his ox. It could end at the empty circle of awakening. In one of the two best-known versions, he walks back into town.', src='oxherd', quote='reenters the ordinary world to apply his enlightenment in the marketplace'),
 dict(t='Pure Land: you come back for the others', b='Shinran taught that those who reach the Pure Land return at once, to help everyone else get there.', src='seppure', quote='immediate return from the Pure Land to this world in order to work for the liberation of all beings'),
 dict(t='Early Buddhism: no, the climb is over', b='The clearest disagreement. In the Buddha’s first sermon, the summit is not wanting to go again. It stays on the map because it cuts against the working answer.', src='sn5611', quote='this is my last rebirth; now there’ll be no more future lives'),
]

NOTES = [
 dict(t='Is there a slope at all?', b='In maths, a gradient needs a height at every point. So first choose what counts as height, then measure how much each step of practice raises it. With four kinds of height there are four gradients, and they can point in different directions. A path can be steep for inner change and flat for truth.'),
 dict(t='Efficient paths need a cost', b='“Steeper” should count the falls too. In a US survey of people who had meditated, 10.6% reported some loss of functioning from it, and those who had bad effects were as glad to have practised as those who hadn’t.', src='goldberg', quote='Some degree of functional impairment was reported by 10.6% of participants'),
 dict(t='What strong evidence would look like', b='Evidence for one shared summit would be a specific, surprising claim found in traditions that never met, that human brains and shared living don’t already explain. Nothing on this map meets that bar yet.'),
]

CORRECTIONS = [
 dict(t='Belief in ghosts in the US is 39%, not 60%', b='Another 19% are unsure.', src='gallup', quote='39%, express a belief in ghosts'),
 dict(t='“Brains over-detect agents” is weaker than its fame', b='It is often given as the reason people see ghosts. A 2025 review says nearly 30 years have produced no supporting evidence. Its authors think people reach for minds to explain what they can’t otherwise explain.', src='willard', quote='garnered several strong critiques and no supportive'),
]
EXTRA = [('awe', 'dispositional awe was positively related to people\'s self-rated curiosity'), ('protocols', 'Native American communities have primary rights for all culturally sensitive materials'),
 ('gebauer', 'neither yoga nor meditation fully quiet the ego; to the contrary, they boost self-enhancement'),
 ('harv', 'is associated with healthier lives, including greater longevity'), ('chen', '139 Chinese Pure Land and Chan Buddhist monks and nuns'),
 ('retract', 'missing data'), ('peoplesesm', 'Table A1a'), ('iepgold', 'highly circumscribed social scope in the cultures of its origin'),
 ('goldberg', 'Participants reporting MRAE were equally glad to have practiced meditation as those not reporting MRAE.')]

def norm(s):
    s = s.replace('’', "'").replace('‘', "'").replace('“', '"').replace('”', '"').replace('ﬁ', 'fi').replace('ﬂ', 'fl').replace('\u00ad', '')
    return re.sub(r'\s+', ' ', s).strip()
def squash(s): return re.sub(r'[\s\-]+', '', norm(s)).lower()
pages = {}
def page(url):
    if url in pages: return pages[url]
    os.makedirs(CACHE, exist_ok=True)
    f = os.path.join(CACHE, hashlib.md5(url.encode()).hexdigest())
    if '--refresh' in sys.argv or not os.path.exists(f) or os.path.getsize(f) < 900 and 'scborromeo' not in url:
        subprocess.run(['curl', '-sL', '-m', '40', '-A', 'Mozilla/5.0', '-o', f, url]); time.sleep(1)
    b = open(f, 'rb').read()
    if b[:4] == b'%PDF': t = subprocess.run(['pdftotext', '-layout', f, '-'], capture_output=True).stdout.decode('utf8', 'replace')
    else:
        t = b.decode('utf8', 'replace')
        if t.lstrip()[:1] == '{': t = json.dumps(json.loads(t), ensure_ascii=False).replace('\\"', '"')
        t = html.unescape(re.sub(r'<[^>]+>', ' ', re.sub(r'(?is)<(script|style).*?</\1>', ' ', t)))
    pages[url] = squash(t); return pages[url]

bad, n = [], 0
def check(where, src, quote):
    global n
    n += 1
    if src not in SOURCES: bad.append((where, 'unknown source ' + src)); return
    if squash(quote) not in page(SOURCES[src][2]): bad.append((where, src, quote))

qids = [q[0] for q in QUESTIONS]; cells = {}
for t, block in CELLS.items():
    for line in block.strip().splitlines():
        q, st, note, src, quote = line.split('|', 4)
        assert q in qids and st in 'ypnd' and (t, q) not in cells, (t, q)
        cells[(t, q)] = dict(t=t, q=q, s=st, note=note, src=src, quote=quote); check((t, q), src, quote)
for t, v in TRADITIONS.items(): check((t, 'goal'), v[5], v[6])
for c in CONTACTS: check(('contact', c[2]), c[5], c[6])
for g in (UNIVERSALS, SUMMITS, VIEW, NOTES, CORRECTIONS):
    for x in g:
        if 'src' in x: check(x.get('id') or x['t'], x['src'], x['quote'])
for s, q in EXTRA: check('extra', s, q)

out = dict(
 updated=time.strftime('%Y-%m-%d'),
 sources={k: dict(label=v[0], url=v[1], kind=v[3]) for k, v in SOURCES.items()},
 questions=[dict(id=a, short=b, q=c) for a, b, c in QUESTIONS],
 worlds=[dict(id=a, name=b) for a, b in WORLDS],
 traditions=[dict(id=k, name=v[0], family=v[1], world=v[2], kinds=v[3], goal=v[4], src=v[5], quote=v[6]) for k, v in TRADITIONS.items()],
 cells=list(cells.values()),
 contacts=[{'from': c[0], 'to': c[1], 'when': c[2], 'what': c[3], 'why': c[4], 'src': c[5], 'quote': c[6]} for c in CONTACTS],
 pair=PAIR, universals=UNIVERSALS, summits=SUMMITS, view=VIEW, notes=NOTES, corrections=CORRECTIONS,
 findings=[],  # results from the companion project on unexplained experiences go here: {title, body, src, traditions:[], questions:[]}
 quotesChecked=n)
print(f'{len(TRADITIONS)} traditions, {len(cells)} cells of {len(TRADITIONS)*len(QUESTIONS)}, {len(SOURCES)} sources, {n} quotes checked, {len(bad)} failed')
for b in bad: print('  FAILED', b)
if bad: sys.exit(1)
json.dump(out, open(OUT, 'w'), ensure_ascii=False, indent=1)
