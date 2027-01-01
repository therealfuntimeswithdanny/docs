---
order: 10
menu: Groups
---

# Groups and shared files

A [group](../drive/groups.md) is a space on the account of whoever made it. A file shared with certain people is a space too, with only that file in it.

In an [Atmosphere Group](../drive/groups.md#use-an-atmosphere-group) the space is on the group's own account. Its `group` record has `atmosphere` set and no members. Who's in it comes from the group's `org.atgrp.members` space, and what they may do from the space's policy.

## The space

Members write to their own repos, so the same file can be in several. The copy saved last is the one to show.

```lexicon
cc.coffeencode.drive.groupSpace
```

## Group

```lexicon
cc.coffeencode.drive.group
```

## Groups you're in

```lexicon
cc.coffeencode.drive.groupRef
```

## Editing lock

```lexicon
cc.coffeencode.drive.groupLock
```

## Deleted file

Nobody can delete a copy in someone else's repo. This says to treat them all as deleted.

```lexicon
cc.coffeencode.drive.groupTombstone
```

## Upload

```lexicon
cc.coffeencode.drive.groupUpload
```
