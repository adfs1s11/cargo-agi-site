const destination = new URL('control/', location.href);
destination.search = location.search;
if (location.hash.startsWith('#/')) destination.hash = location.hash;
location.replace(destination.href);
