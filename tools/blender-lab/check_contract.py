"""Host-side tests for the contract. Real Blender runs are intentionally separate."""
import copy
import sys
from pathlib import Path
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parent))
import shift_contract as rules

class Contract(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base=Path(temp.name)
        for name in rules.NAMES:
            (self.base/name).write_bytes(name.encode())
        self.uid='1'*32
        self.original={'scene':'demo','mode':'OBJECT','active':self.uid,'selected':[self.uid],'camera':'cam',
            'objects':[{'kind':'MESH','id':n*32,'title':'样块','material':'Red','world':[[1,0,0,-1.5]],'local':[[1,0,0,-1.5]]} for n in ('1','2')]}
        self.moved=copy.deepcopy(self.original)
        for k in ('world','local'):
            self.moved['objects'][0][k][0][3]=-1.0
        self.plan=rules.make_plan(self.base,self.original,self.moved,self.uid)
        self.token=rules.digest(self.plan)
        rules.save_record(self.base/'review.json',self.plan)

    def apply(self):
        rules.promote(self.base,self.token,self.original,self.moved)

    def test_readback_and_duplicate(self):
        self.apply()
        self.assertFalse((self.base/'verified.json').exists())
        self.assertEqual(rules.receipt(self.base,self.token,self.original,self.moved)['state'],'verified')
        with self.assertRaisesRegex(ValueError,'existing result'):
            self.apply()
        self.assertEqual((self.base/'original.blend').read_bytes(),b'original.blend')
        (self.base/'result.blend').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError,'approved copy'):
            rules.receipt(self.base,self.token,self.original,self.moved)

    def test_revocation_and_claim_survives_interruption(self):
        rules.save_record(self.base/'revoked',{'id':self.token})
        with self.assertRaisesRegex(ValueError,'revoked'):
            self.apply()
        self.assertFalse((self.base/'claim.json').exists())
        (self.base/'revoked').unlink()
        rules.save_record(self.base/'claim.json',{'id':self.token})
        with self.assertRaises(FileExistsError):
            self.apply()
        self.assertFalse((self.base/'result.blend').exists())

    def test_preview_changes(self):
        for name in rules.NAMES:
            f=self.base/name
            f.write_bytes(b'different')
            with self.assertRaisesRegex(ValueError,'changed'):
                self.apply()
            f.write_bytes(name.encode())
        with self.assertRaisesRegex(ValueError,'approval'):
            rules.check(self.base,'0'*64)
        self.assertFalse((self.base/'claim.json').exists())

    def test_same_title_ambiguous_selection_wrong_scene_and_edit_mode(self):
        with self.assertRaises(ValueError):
            rules.target(self.original,'样块')
        bad=copy.deepcopy(self.original)
        bad['objects'][1]['id']=self.uid
        with self.assertRaisesRegex(ValueError,'ambiguous'):
            rules.target(bad,self.uid)
        for delta in ({'selected':['2'*32]},{'mode':'EDIT_MESH'},{'active':'2'*32}):
            with self.assertRaises(ValueError):
                rules.target({**self.original,**delta},self.uid)
        for p in [{'scene':'other'},{'camera':'different'}]:
            with self.assertRaisesRegex(ValueError,'protected'):
                rules.verify(self.original,{**self.moved,**p},self.uid)

    def test_changes_to_other_objects_or_material_rejected(self):
        for index in (0,1):
            for field,value in (('material','Green'),('world',[[1,0,0,-3.0]]),('local',[[1,0,0,-1.25]])):
                extra=copy.deepcopy(self.moved)
                extra['objects'][index][field]=value
                with self.assertRaisesRegex(ValueError,'protected'):
                    rules.promote(self.base,self.token,self.original,extra)
        self.assertFalse((self.base/'claim.json').exists())

if __name__=='__main__':
    unittest.main(verbosity=2)
