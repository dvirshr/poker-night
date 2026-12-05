-- avatars: each player sets his own; built-in key or a photo in his own folder; others in his group can see it
\set ON_ERROR_STOP 1
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
update public.profiles set avatar = 'av:shark' where id = '00000000-0000-0000-0000-00000000000a';
select test.ok((select avatar from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'av:shark', 'player sets a built-in avatar');
update public.profiles set avatar = 'img:00000000-0000-0000-0000-00000000000a/1796463532123.jpg' where id = '00000000-0000-0000-0000-00000000000a';
select test.ok((select avatar from public.profiles where id = '00000000-0000-0000-0000-00000000000a') like 'img:%', 'player sets his own photo');
select test.fails($$update public.profiles set avatar = 'img:00000000-0000-0000-0000-00000000000d/1796463532123.jpg' where id = '00000000-0000-0000-0000-00000000000a'$$, 'check', 'photo from another folder rejected');
select test.fails($$update public.profiles set avatar = 'https://evil.example/x.jpg' where id = '00000000-0000-0000-0000-00000000000a'$$, 'check', 'outside link rejected');
select test.fails($$update public.profiles set avatar = 'av:Shark!' where id = '00000000-0000-0000-0000-00000000000a'$$, 'check', 'bad key rejected');
update public.profiles set avatar = 'av:fox' where id = '00000000-0000-0000-0000-00000000000a';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select test.ok((select avatar from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'av:fox', 'group mate sees the avatar');
update public.profiles set avatar = 'av:fish' where id = '00000000-0000-0000-0000-00000000000a';
reset role;
select test.ok((select avatar from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'av:fox', 'nobody else can change it');
update public.profiles set deleted_at = now() where id = '00000000-0000-0000-0000-00000000000a';
select test.ok((select avatar from public.profiles where id = '00000000-0000-0000-0000-00000000000a') is null, 'deleted account loses its avatar');
update public.profiles set deleted_at = null where id = '00000000-0000-0000-0000-00000000000a';
