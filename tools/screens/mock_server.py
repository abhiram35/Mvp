# A stand-in for the Supabase API with made-up sample data, for taking screenshots of the app
# (tools/screens/drive.py, .github/workflows/android-screens.yml). Nothing here is real: no
# database, no accounts. Any email and password signs in as the sample player.
#   python3 tools/screens/mock_server.py [port]      default 8766, on every interface
import sys
import json, http.server, base64, datetime, re
from urllib.parse import urlparse, parse_qs
def iso(mins):
    return (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=mins)).strftime('%Y-%m-%dT%H:%M:%SZ')
def future(hours):
    return (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=hours)).strftime('%Y-%m-%dT%H:%M:%SZ')
def art(text, a, b):
    svg = f"<svg xmlns='http://www.w3.org/2000/svg' width='460' height='215'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='{a}'/><stop offset='1' stop-color='{b}'/></linearGradient></defs><rect width='460' height='215' fill='url(#g)'/><text x='30' y='130' font-family='Arial' font-weight='bold' font-size='64' fill='white' opacity='0.9'>{text}</text></svg>"
    return 'data:image/svg+xml;base64,' + base64.b64encode(svg.encode()).decode()
G = [
 dict(id='valorant', name='VALORANT', category='competitive', emoji='🎯', a='#ff4655', b='#0f1923'),
 dict(id='cs2', name='Counter-Strike 2', category='competitive', emoji='💣', a='#de9b35', b='#1b2838'),
 dict(id='bgmi', name='Battlegrounds Mobile India', category='competitive', emoji='🪂', a='#f2a900', b='#2b2b2b'),
 dict(id='free_fire_max', name='Free Fire MAX', category='competitive', emoji='🔥', a='', b=''),
 dict(id='league_of_legends', name='League of Legends', category='competitive', emoji='🏰', a='', b=''),
 dict(id='genshin_impact', name='Genshin Impact', category='casual', emoji='🌸', a='', b=''),
 dict(id='minecraft', name='Minecraft', category='casual', emoji='⛏️', a='', b=''),
 dict(id='fortnite', name='Fortnite', category='competitive', emoji='🦙', a='', b=''),
]
GAMES = [dict(id=g['id'], name=g['name'], platforms=['pc'], ranks=[], emoji=g['emoji'], category=g['category'], is_coop=False, steam_appid=(730 if g['id']=='cs2' else None), logo_url=(art('VALORANT', '#ff4655', '#0f1923') if g['id']=='valorant' else None), squadable=True) for g in G]
def poster(path):
    # A tournament poster (portrait) or a screenshot (wide), by file name.
    if 'poster' in path:
        return ("<svg xmlns='http://www.w3.org/2000/svg' width='1080' height='1350'><defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'>"
                "<stop offset='0' stop-color='#ff4655'/><stop offset='1' stop-color='#0f1923'/></linearGradient></defs>"
                "<rect width='1080' height='1350' fill='url(#g)'/><text x='80' y='520' font-family='Arial Black,Arial' font-weight='900' font-size='150' fill='white'>VINQ</text>"
                "<text x='80' y='680' font-family='Arial Black,Arial' font-weight='900' font-size='150' fill='white'>CUP #1</text>"
                "<text x='80' y='820' font-family='Arial' font-size='60' fill='white' opacity='0.85'>5v5 · 8 teams · Sat 9 PM</text>"
                "<rect x='80' y='1050' width='560' height='120' rx='60' fill='white'/><text x='150' y='1130' font-family='Arial' font-weight='bold' font-size='56' fill='#0f1923'>REGISTER NOW</text></svg>")
    hue = {'a': ('#1b2838', '#3a6ea5'), 'b': ('#2b2b2b', '#f2a900'), 'c': ('#0f1923', '#7b2ff7')}
    a, b = hue.get(path.split('/')[-1][0], ('#333', '#888'))
    return (f"<svg xmlns='http://www.w3.org/2000/svg' width='1600' height='900'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>"
            f"<stop offset='0' stop-color='{a}'/><stop offset='1' stop-color='{b}'/></linearGradient></defs><rect width='1600' height='900' fill='url(#g)'/>"
            f"<circle cx='800' cy='450' r='160' fill='none' stroke='white' stroke-width='14' opacity='0.6'/><line x1='800' y1='250' x2='800' y2='650' stroke='white' stroke-width='10' opacity='0.6'/>"
            f"<line x1='600' y1='450' x2='1000' y2='450' stroke='white' stroke-width='10' opacity='0.6'/></svg>")
def prof(i, u, d, region='india_south'): return dict(id=i, username=u, display_name=d, avatar_url=None, bio=None, region=region, languages=['English'], play_style='both', has_mic=True, play_times=[], created_at='2026-12-01')
ME = dict(prof('me','spid3y','Spidey05'), age_band='adult', terms_version='v1', terms_accepted_at='2026-12-01', birth_month='2000-01-01', gender=None, duo_with=[])
TOUR = dict(id='t1', organiser_id='me', game_id='valorant', name='Vinq Cup #1', description='5v5 single elimination', prize='₹2,000 + Discord role', region='india_south', max_teams=8, match_format='bo1', final_format='bo3', registration_closes_at=future(40), starts_at=future(52), stream_url='https://www.twitch.tv/vinq', status='registration', featured_match_id=None, winner_team_id=None, created_at=iso(300), updated_at=iso(300))
AUTHOR = dict(id='me', username='spid3y', display_name='Spidey05', avatar_url=None)
def post(i, kind, title, body, mins, game=None, images=None, tid=None, gg=0, replies=0):
    return dict(post=dict(id=i, author_id=AUTHOR['id'] if i == 'p1' else 'f1', kind=kind, game_id=game, title=title, body=body, is_spoiler=False, is_sensitive=False,
                          solved_reply_id=None, gg_count=gg, reply_count=replies, last_activity_at=iso(mins), created_at=iso(mins), updated_at=iso(mins),
                          images=images or [], tournament_id=tid),
                author=AUTHOR if i == 'p1' else dict(id='f1', username='kira_op', display_name='Kira', avatar_url=None), has_gg=False, is_solved=False)
NEWSBOT = dict(id='nb', username='vinqnews', display_name='Vinq News', avatar_url=None)
def news(i, title, body, mins, game, link, source, gg=0, replies=0):
    return dict(post=dict(id=i, author_id='nb', kind='news', game_id=game, title=title, body=body, is_spoiler=False, is_sensitive=False,
                          solved_reply_id=None, gg_count=gg, reply_count=replies, last_activity_at=iso(mins), created_at=iso(mins), updated_at=iso(mins),
                          images=[], tournament_id=None, link_url=link, source_name=source),
                author=NEWSBOT, has_gg=False, is_solved=False)
POSTS = [
  news('n1', 'VCT Pacific Kickoff: groups drawn, Indian teams in Group B', 'Riot revealed the Kickoff groups for VCT Pacific. Matches start on 14 January, with the top three teams going to Masters.', 12, 'valorant', 'https://www.invenglobal.com/articles/1/vct-pacific-kickoff', 'Inven Global', 48, 9),
  post('p1', 'event', 'Join Vinq Cup #1: 5v5 VALORANT, 8 teams', 'Saturday 9 PM IST. Free entry, single elimination, final is Bo3. Captains register your team from the tournament page. Streamed on Twitch.', 25, 'valorant', ['me/poster.jpg'], 't1', 14, 6),
  post('p2', 'take', 'New Ascent changes are actually great for B site holds', 'Hear me out: the new cover at B main gives the anchor a real off-angle and the retake is still fair. Screens below.', 90, 'valorant', ['f1/a1.jpg', 'f1/b2.jpg', 'f1/c3.jpg'], None, 32, 11),
  post('p3', 'question', 'Ping jumps to 200+ every evening on BGMI', 'Jio fibre, 100 Mbps. Fine in the morning, unplayable after 8 PM. Already tried DNS change.', 200, 'bgmi', None, None, 3, 4),
  news('n2', 'Counter-Strike 2 Update: Train returns to the Active Duty pool', 'MAPS Train has replaced Anubis in the Active Duty map pool. Fixed a bug where smokes could be seen through on low settings.', 260, 'cs2', 'https://store.steampowered.com/news/app/730/view/1', 'Steam', 120, 31),
]
SUGG = [
  dict(profile=prof('s1','arjun_fps','Arjun'), games=['valorant','cs2'], mutual_friends=3, shared_games=2, teammate=False, chatted=False, same_region=True, same_language=True),
  dict(profile=prof('s2','neha.gg','Neha'), games=['valorant'], mutual_friends=0, shared_games=1, teammate=True, chatted=False, same_region=True, same_language=True),
  dict(profile=prof('s3','vikram_igl','Vikram Singh Rathore'), games=['cs2'], mutual_friends=0, shared_games=0, teammate=False, chatted=True, same_region=False, same_language=False),
  dict(profile=prof('s4','sara_clutch','Sara'), games=['valorant'], mutual_friends=0, shared_games=1, teammate=False, chatted=False, same_region=True, same_language=False),
  dict(profile=prof('s5','newbie_7','Dev'), games=[], mutual_friends=0, shared_games=0, teammate=False, chatted=False, same_region=False, same_language=False),
]
FRIEND_PROFILES = [prof('f1','kira_op','Kira'), prof('f2','zenith','Zenith'), prof('f3','neon_rush','Neon'), prof('f4','sage_main','Sagey'), prof('f5','oppo_aim','Oppo'), prof('f6','vandal_v','Vandal')]
CLIP = dict(id='k1', author_id='f1', game_id='valorant', url='https://www.youtube.com/watch?v=abc', platform='youtube', video_id='abc', title='1v4 clutch on Ascent', caption=None,
            tournament_id=None, gg_count=930, comment_count=120, view_count=8210, created_at=iso(300), removed_at=None, is_sensitive=False)
FRIENDS = [dict(id=f'fs{i}', requester_id='me', addressee_id=pp['id'], status='accepted', created_at='2026-12-20', requester=ME, addressee=pp) for i, pp in enumerate(FRIEND_PROFILES)]
FRIENDS.append(dict(id='fs8', requester_id='me', addressee_id='s4', status='pending', created_at='2026-12-26', requester=ME, addressee=SUGG[3]['profile']))
FRIENDS.append(dict(id='fs9', requester_id=SUGG[0]['profile']['id'], addressee_id='me', status='pending', created_at=iso(30), requester=SUGG[0]['profile'], addressee=ME))
FRIENDS.append(dict(id='fs10', requester_id=SUGG[1]['profile']['id'], addressee_id='me', status='pending', created_at=iso(90), requester=SUGG[1]['profile'], addressee=ME))
def notif(i, typ, title, body, mins, actor=None, read=True):
    data = dict(route=dict(pathname='/notifications'))
    if actor: data['actor_id'] = actor
    return dict(id=i, recipient_id='me', type=typ, title=title, body=body, data=data, read_at=(iso(mins) if read else None), created_at=iso(mins))
NOTIFS = [
  notif('n1', 'clip_comment', 'Kira commented on your clip', '"that flick was insane"', 12, 'f1', False),
  notif('n2', 'team_invite', 'Night Owls invited you to their team', None, 50, 'f2', False),
  notif('n3', 'lfg_accepted', 'You are in: Ranked 5-stack, chill', 'Say hi in the squad chat', 300, 'f1'),
  notif('n4', 'scrim_update', 'Scrim booked: NOWL vs BRV', 'Tomorrow 9:00 PM IST', 1600, None),
  notif('n5', 'community_reply', 'Zenith replied to your question', 'Use Omen on Lotus, smokes are fast', 4000, 'f2'),
  notif('n6', 'rating_received', 'A teammate praised your comms', None, 15000, None),
]
GGS = [
  dict(kind='clip', item_id='c9', title='Ace on Ascent', platform='youtube', video_id='dQw4w9WgXcQ', thumb=None, gg_count=5, last_at=iso(5),
       likers=[dict(id=x['id'], username=x['username'], display_name=x['display_name'], avatar_url=None) for x in FRIEND_PROFILES]),
  dict(kind='post', item_id='p1', title='Join Vinq Cup #1', platform=None, video_id=None, thumb='me/poster.jpg', gg_count=1, last_at=iso(700),
       likers=[dict(id='f2', username='zenith', display_name='Zenith', avatar_url=None)]),
]

TEAM_FIELDS = ('id','game_id','name','tag','region','captain_id','created_at')
def team(i, name, tag, region='india_south', cap='x'):
    return dict(id=i, game_id='valorant', name=name, tag=tag, region=region, captain_id=cap, created_at=iso(9000))
MYTEAM = dict(team('tm', 'Night Owls', 'NOWL', cap='me'), servers=['mumbai','singapore'])
OTHERS = [team('t2', 'Bravo Kings', 'BRV'), team('t3', 'Mumbai Mavericks', 'MMV', 'india_west'), team('t4', 'Delta North', 'DLT', 'india_north'), team('t5', 'Chennai Six', 'CH6')]
ALLTEAMS = {x['id']: x for x in [MYTEAM] + OTHERS}
def scrim(i, host, hours, fmt='bo3', notes=None, rmin=None, rmax=None, stream=False, challenged=None):
    return dict(id=i, game_id='valorant', host_team_id=host['id'], opponent_team_id=None, region=host['region'], scheduled_at=future(hours), format=fmt,
                rank_min=rmin, rank_max=rmax, notes=notes, status='open', host_checked_in_at=None, opp_checked_in_at=None, host_score=None, opp_score=None,
                no_show_team_id=None, cancelled_by_team_id=None, late_cancel=False, conversation_id=None, stream_allowed=stream, stream_url=None, featured_at=None,
                challenged_team_id=challenged, created_by='x', created_at=iso(60), updated_at=iso(60), host=host, opponent=None)
OPEN = [dict(scrim('s1', OTHERS[0], 5, notes='Ascent / Bind / Lotus, we host', rmin='Gold 1', rmax='Diamond 3', stream=True), server='singapore'),
        dict(scrim('s5', OTHERS[1], 8, 'bo1'), server='tokyo'),
        scrim('s2', OTHERS[1], 26, 'bo1'), scrim('s3', OTHERS[0], 50, 'bo1'), scrim('s4', OTHERS[3], 30, 'bo5', notes='Need a scrim before Sunday cup')]
CHALLENGE = scrim('c1', OTHERS[2], 20, 'bo3', notes='Rematch?', challenged='tm')
LADDER_ROWS = [
  dict(rank=1, team_id='t2', name='Bravo Kings', tag='BRV', region='india_south', played=9, wins=8, losses=1, no_shows=0, late_cancels=0, points=25, eligible_rank=1, qualified=True),
  dict(rank=2, team_id='tm', name='Night Owls', tag='NOWL', region='india_south', played=7, wins=5, losses=2, no_shows=0, late_cancels=1, points=16, eligible_rank=2, qualified=True),
  dict(rank=3, team_id='t3', name='Mumbai Mavericks', tag='MMV', region='india_west', played=6, wins=4, losses=2, no_shows=0, late_cancels=0, points=14, eligible_rank=3, qualified=True),
  dict(rank=4, team_id='t5', name='Chennai Six', tag='CH6', region='india_south', played=2, wins=2, losses=0, no_shows=0, late_cancels=0, points=6, eligible_rank=None, qualified=False),
  dict(rank=5, team_id='t4', name='Delta North', tag='DLT', region='india_north', played=4, wins=1, losses=3, no_shows=1, late_cancels=0, points=3, eligible_rank=4, qualified=True),
]
def members(team_id):
    ppl = ([ME] + FRIEND_PROFILES + [x['profile'] for x in SUGG])[:5]
    roles = ['captain','player','player','player','sub']
    return [dict(team_id=team_id, profile_id=p['id'], game_id='valorant', role=r, joined_at=iso(9000-i), profile=dict(id=p['id'], username=p['username'], display_name=p.get('display_name'), avatar_url=p.get('avatar_url')))
            for i,(p,r) in enumerate(zip(ppl, roles))]


def mode():
    return 'captain'
SESSION_USER = dict(id='me', aud='authenticated', role='authenticated', email='player@example.com', email_confirmed_at='2026-12-01T00:00:00Z',
                    app_metadata=dict(provider='email', providers=['email']), user_metadata={}, identities=[], created_at='2026-12-01T00:00:00Z')
def session():
    b64 = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    exp = 4102444800
    token = '.'.join([b64(dict(alg='HS256', typ='JWT')), b64(dict(sub='me', exp=exp, role='authenticated', aud='authenticated')), 'sig'])
    return dict(access_token=token, refresh_token='sample', token_type='bearer', expires_in=31536000, expires_at=exp, user=SESSION_USER)
def tview(t): return dict(id=t['id'], game_id='valorant', name=t['name'], tag=t['tag'], region=t['region'], servers=t.get('servers', ['mumbai','singapore']), captain_id='x')
def opening(i, t, role, spots, members, mins, note=None, mic=True, applicants=0, my=None, filled=0):
    return dict(id=i, role=role, spots=spots, filled=filled, mic=mic, note=note, created_at=iso(mins), bumped_at=iso(mins), expires_at=future(24*12),
                spots_left=spots-filled, members=members, team=tview(t), applicants=applicants, my_status=my)
BOARD = [
  opening('o1', OTHERS[1], 'duelist', 2, 3, 40, 'Immortal 1+ duelist for weekday scrims, 8–11 pm IST. Comms in English or Hindi.', True, 4),
  opening('o2', OTHERS[3], 'any', 1, 4, 180, 'Last spot before our Sunday cup. Any role, chill but competitive.', True, 2, 'pending'),
  opening('o3', OTHERS[2], 'controller', 1, 4, 600, None, False, 1),
  opening('o4', MYTEAM, 'sentinel', 1, 3, 90, 'Need a Killjoy/Cypher main', True, 3),
  opening('o5', OTHERS[0], 'sub', 1, 5, 1500, 'Sub for tournaments, must be free Sundays', False, 0),
]
def agent(i, p, roles, servers, note, mins, mic=True, invited=False, is_me=False):
    return dict(game_id='valorant', roles=roles, servers=servers, mic=mic, note=note, created_at=iso(mins), bumped_at=iso(mins), expires_at=future(24*10),
                is_me=is_me, invited=invited, profile=dict(id=p['id'], username=p['username'], display_name=p.get('display_name'), avatar_url=None, region=p.get('region','india_south')))
def agents():
    allp = FRIEND_PROFILES + [s['profile'] for s in SUGG]
    return [agent('a1', allp[0], ['duelist','flex'], ['mumbai','singapore'], 'Ascendant 3 Jett/Raze. Free evenings and weekends.', 25),
            agent('a2', allp[1], ['controller'], ['mumbai'], 'Omen/Brim main, can IGL', 160, True, True),
            agent('a3', allp[2], ['any'], [], None, 900, False),
            agent('a4', allp[3], ['sentinel','initiator'], ['singapore','hong_kong'], 'Looking for a serious team for VCT Challengers qualifiers', 2000)]
APPS = [dict(id='ap1', opening_id='o4', team_id='tm', profile_id='f1', message='Diamond 3 Killjoy main, mic on, free 9 pm onwards', status='pending', created_at=iso(35), role='sentinel',
             profile=dict(id='f1', username='kira_op', display_name='Kira', avatar_url=None, region='india_south')),
        dict(id='ap2', opening_id='o4', team_id='tm', profile_id='f2', message=None, status='pending', created_at=iso(12), role='sentinel',
             profile=dict(id='f2', username='zenith', display_name='Zenith', avatar_url=None, region='india_west'))]
MY_OPENINGS = [dict(id='o4', team_id='tm', role='sentinel', spots=1, filled=0, mic=True, note='Need a Killjoy/Cypher main', status='open', created_by='me', created_at=iso(90), bumped_at=iso(90), expires_at=future(24*12)),
               dict(id='o6', team_id='tm', role='duelist', spots=1, filled=0, mic=False, note=None, status='open', created_by='me', created_at=iso(30), bumped_at=iso(30), expires_at=future(24*13))]

class H(http.server.BaseHTTPRequestHandler):
    def cors(self):
        self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Access-Control-Allow-Headers', '*'); self.send_header('Access-Control-Allow-Methods', '*'); self.send_header('Access-Control-Expose-Headers', 'Content-Range')
    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.end_headers()
    def reply(self, out, ctype='application/json'):
        data = out.encode() if isinstance(out, str) else json.dumps(out).encode()
        self.send_response(200); self.cors(); self.send_header('Content-Type', ctype); self.end_headers(); self.wfile.write(data)
    def do_HEAD(self):
        self.send_response(200); self.cors(); self.send_header('Content-Range', '*/3'); self.send_header('Content-Type', 'application/json'); self.end_headers()
    def do_GET(self):
        p = self.path
        single = 'vnd.pgrst.object' in (self.headers.get('Accept') or '')
        if single and p.startswith('/rest/v1/profiles'):
            pid = re.search(r'id=eq\.([\w-]+)', p)
            pid = pid.group(1) if pid else 'me'
            allp = {x['id']: x for x in FRIEND_PROFILES + [ME]}
            return self.reply(dict(allp.get(pid, ME), bio='IGL on weekends. Ascent main, coffee addict.', created_at='2026-11-02'))
        if p.startswith('/rest/v1/team_openings'):
            m = re.search(r'[?&]id=eq\.([\w-]+)', p)
            if m:
                o = [x for x in BOARD if x['id'] == m.group(1)][:1]
                return self.reply([dict(o[0], team_id=o[0]['team']['id'], status='open')] if o else [])
            return self.reply(MY_OPENINGS if mode() == 'captain' else [MY_OPENINGS[0]])
        if p.startswith('/rest/v1/team_applications'):
            if mode() == 'free': return self.reply([dict(id='ma1', team_id='t5', opening_id='o2', message=None, status='pending', created_at=iso(100), team=dict(tview(OTHERS[3])), opening=dict(role='any'))])
            return self.reply([])
        if p.startswith('/rest/v1/free_agents'):
            return self.reply([])
        if p.startswith('/rest/v1/team_members') and mode() == 'free' and 'profile_id=eq.me' in p:
            return self.reply([])
        if p.startswith('/rest/v1/team_members') and 'team_id=eq.tm' in p and 'profile_id=eq' not in p:
            return self.reply(members('tm')[:3])
        if p.startswith('/rest/v1/teams'):
            m = re.search(r'id=eq\.([\w-]+)', p)
            t = ALLTEAMS.get(m.group(1)) if m else None
            return self.reply(t if single else ([t] if t else list(ALLTEAMS.values())))
        if p.startswith('/rest/v1/team_members'):
            if 'profile_id=eq.me' in p: return self.reply([dict(role='captain', team=MYTEAM)])
            m = re.search(r'team_id=eq\.([\w-]+)', p)
            return self.reply(members(m.group(1) if m else 'tm'))
        if p.startswith('/rest/v1/scrims'):
            m = re.search(r'[?&]id=eq\.([\w-]+)', p)
            if m:
                hit = [x for x in OPEN + [CHALLENGE] if x['id'] == m.group(1)]
                return self.reply((hit[0] if hit else None) if single else hit)
            if 'challenged_team_id=in' in p: return self.reply([CHALLENGE])
            if 'status=eq.open' in p: return self.reply(OPEN + [CHALLENGE])
            return self.reply([])
        if not single and p.startswith('/rest/v1/clips') and 'author_id=eq.' in p:
            titles = ['1v4 clutch on Ascent', 'Jett dash ace', 'Retake with 1 HP', 'Op flick', 'Sage wall trick', 'Team wipe', 'Last round', 'Knife kill']
            return self.reply([dict(CLIP, id=f'k{i}', title=t, gg_count=930 - i * 90, video_id='x', platform='upload' if i % 3 == 2 else 'youtube', thumb_path=None,
                                    created_at=iso(300 + i * 60), author=dict(id='me', username='spid3y', display_name='Spidey05', avatar_url=None)) for i, t in enumerate(titles)])
        if p.startswith('/rest/v1/clip_view_totals'):
            return self.reply([dict(clip_id=f'k{i}', views=2400 - i * 250) for i in range(8)])
        if not single and p.startswith('/rest/v1/clips') and 'id=eq.' in p:
            return self.reply([dict(CLIP, author=dict(id='f1', username='kira_op', display_name='Kira', avatar_url=None))])
        if single and p.startswith('/rest/v1/clips'):
            return self.reply(dict(CLIP, author=dict(id='f1', username='kira_op', display_name='Kira', avatar_url=None)))
        if single and p.startswith('/rest/v1/clip_ggs'): return self.reply(None)
        if single and p.startswith('/rest/v1/steam_accounts'):
            return self.reply(dict(profile_id='me', steam_id='76561198000000000', persona_name='spid3y', avatar_url=None, profile_url='https://steamcommunity.com/id/spid3y/', library_public=True, game_count=14,
                games=[dict(appid=3768760, name='007 First Light', playtime_hours=12.5), dict(appid=730, name='Counter-Strike 2', playtime_hours=410), dict(appid=1172470, name='Apex Legends', playtime_hours=55), dict(appid=2651280, name="Marvel's Spider-Man 2", playtime_hours=31)],
                cs2_stats=dict(kills=420, deaths=736, headshots=105, mvps=1, rounds=300, rounds_won=99, matches_played=0, matches_won=0, hours=0.6), synced_at=iso(30)))
        if single: return self.reply(None)
        if p.startswith('/rest/v1/profile_games'):
            return self.reply([dict(profile_id='me', game_id='valorant', rank='Diamond 2', role='Controller', play_status='playing', created_at='2026-12-01'),
                               dict(profile_id='me', game_id='cs2', rank='Gold Nova', role='Entry', play_status=None, created_at='2026-12-01'),
                               dict(profile_id='me', game_id='bgmi', rank='Ace', role=None, play_status=None, created_at='2026-12-01')]
                              + [dict(profile_id='me', game_id=g, rank=None, role=None, play_status=None, created_at='2026-12-01') for g in ['free_fire_max','league_of_legends','fortnite','genshin_impact','minecraft']])
        if p.startswith('/storage/v1/object/public/'): return self.reply(poster(p), 'image/svg+xml')
        if p.startswith('/auth/v1/user'): return self.reply(SESSION_USER)
        if p.startswith('/rest/v1/games'): return self.reply(GAMES)
        if p.startswith('/rest/v1/tournaments'):
            return self.reply(TOUR if 'vnd.pgrst.object' in (self.headers.get('Accept') or '') else [TOUR])
        if p.startswith('/rest/v1/tournament_teams'): return self.reply([dict(tournament_id='t1', status='registered')] * 5)
        if p.startswith('/rest/v1/friendships'): return self.reply(FRIENDS)
        if p.startswith('/rest/v1/notifications'): return self.reply(NOTIFS)
        if p.startswith('/rest/v1/profiles'):
            allp = FRIEND_PROFILES + [s['profile'] for s in SUGG] + [ME]
            m = re.search(r'[?&]id=eq\.([\w-]+)', p)
            if m:
                hit = [dict(x, bio='IGL on weekends. Ascent main, coffee addict.') for x in allp if x['id'] == m.group(1)]
                return self.reply(hit[:1])
            return self.reply(FRIEND_PROFILES + [s['profile'] for s in SUGG])
        return self.reply([])
    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0); body = self.rfile.read(n)
        p = self.path
        if p.startswith('/auth/v1/token'): return self.reply(session())
        if 'list_team_openings' in p:
            if mode() == 'free': return self.reply([dict(o, my_status=o['my_status']) for o in BOARD if o['id'] != 'o4'] + [dict(BOARD[3], my_status=None)])
            return self.reply(BOARD)
        if 'list_free_agents' in p: return self.reply(agents())
        if 'list_team_applications' in p: return self.reply(APPS)
        if 'get_my_profile' in p: return self.reply(ME)
        if 'get_scrim_ladder' in p: return self.reply(LADDER_ROWS)
        if 'get_activity_ggs' in p: return self.reply(GGS)
        if 'count_unread_notifications' in p: return self.reply(2)
        if 'get_team_stats' in p: return self.reply(dict(played=7, wins=5, losses=2, no_shows=0, late_cancels=1, reliability=88))
        if 'list_community_posts_page' in p: return self.reply(dict(items=POSTS, next_cursor=None))
        if 'get_community_post' in p:
            pid = json.loads(body or b'{}').get('p_post_id', 'p1')
            return self.reply([x for x in POSTS if x['post']['id'] == pid][:1] or [POSTS[0]])
        if 'suggest_friends' in p: return self.reply(SUGG)
        if 'get_my_play_now' in p: return self.reply(None)
        if 'list_play_now' in p:
            return self.reply([
              dict(profile=FRIEND_PROFILES[0], game_id='valorant', until=future(0.7), note='need a duelist', is_friend=True, plays_my_game=True),
              dict(profile=SUGG[1]['profile'], game_id='valorant', until=future(1.5), note=None, is_friend=False, plays_my_game=True),
              dict(profile=SUGG[2]['profile'], game_id='cs2', until=future(0.4), note=None, is_friend=False, plays_my_game=True),
              dict(profile=SUGG[4]['profile'], game_id='bgmi', until=future(1.9), note=None, is_friend=False, plays_my_game=False)])
        if 'list_lobbies_to_rate' in p: return self.reply([dict(lfg_post_id='l1', title='Ranked 5-stack, chill', game_id='valorant', created_at=iso(180), unrated=3)])
        if 'list_my_conversations' in p: return self.reply([
            dict(conversation_id='c1', is_group=False, title='Kira', avatar_url=None, other_profile_id='f1', last_message='gg', last_message_at=iso(5), unread_count=0),
            dict(conversation_id='c2', is_group=False, title='Ravi', avatar_url=None, other_profile_id='r9', last_message='ok', last_message_at=iso(50), unread_count=0),
            dict(conversation_id='c3', is_group=True, title='Squad', avatar_url=None, other_profile_id=None, last_message='hi', last_message_at=iso(2), unread_count=0)])
        if 'get_follow_summary' in p:
            pid = json.loads(body or b'{}').get('p_profile_id')
            return self.reply(dict(followers=1284 if pid == 'me' else 342, following=87, hidden=False, i_follow=False, follows_me=pid != 'me', can_follow=pid != 'me'))
        if 'follow_profile' in p: return self.reply(dict(followers=343, following=87, hidden=False, i_follow=True, follows_me=True, can_follow=True))
        if 'get_creator_stats' in p:
            days = json.loads(body or b'{}').get('p_days', 7)
            import random
            random.seed(days)
            daily = [dict(day=(datetime.date.today() - datetime.timedelta(days=days - 1 - i)).isoformat(), views=random.choice([0, 12, 30, 44, 61, 80, 120, 210])) for i in range(days)]
            return self.reply(dict(days=days, since=daily[0]['day'], clips=14, clips_period=3, views=18420, views_period=sum(d['views'] for d in daily), ggs=2310, ggs_period=184,
                comments=420, comments_period=37, shares_period=52, followers=1284, followers_period=96, daily=daily,
                top_clips=[dict(id='k1', title='1v4 clutch on Ascent', platform='youtube', video_id='abc', thumb=None, created_at=iso(3000), view_count=8210, gg_count=930, comment_count=120, views_period=1840),
                           dict(id='k2', title='Jett dash ace', platform='youtube', video_id='def', thumb=None, created_at=iso(9000), view_count=5120, gg_count=610, comment_count=88, views_period=920),
                           dict(id='k3', title='Retake with 1 HP', platform='upload', video_id='x', thumb=None, created_at=iso(12000), view_count=2010, gg_count=240, comment_count=31, views_period=410)]))
        if 'list_follows' in p:
            return self.reply([dict(profile=dict(id=x['id'], username=x['username'], display_name=x['display_name'], avatar_url=None), followed_at=iso(10 * i), mutual=i % 2 == 0)
                               for i, x in enumerate(FRIEND_PROFILES + [s['profile'] for s in SUGG])])
        if 'record_clip_view' in p: return self.reply(True)
        if 'get_safety_prefs' in p: return self.reply(dict(filter_language=True, show_sensitive=False, dm_policy='everyone', age_band='adult'))
        if 'get_friend_count' in p: return self.reply(12)
        if 'get_clip_feed_page' in p: return self.reply(dict(items=[], next_cursor=None))
        if 'get_player_stats' in p: return self.reply(dict(xp=340, level=3, xp_into_level=140, xp_for_next=250, squads_joined=9, lobbies_hosted=3, solutions=2, ratings_received=7, positive_ratings=6, top_tags=['good_comms','clutch']))
        return self.reply([])
    def log_message(self, fmt, *a):
        print(self.command, self.path.split('?')[0], flush=True)
if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    http.server.ThreadingHTTPServer(('0.0.0.0', port), H).serve_forever()
