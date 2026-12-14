"""Small constructed fixtures. Does not read the dataset or model."""
import unittest
from score import js, share, evaluate, estimate
from sensitivity import slates, endpoints, evaluate_reversal


class Controls(unittest.TestCase):
    def setUp(self):
        self.keys=list('abcdef')
        self.gold=dict(zip(self.keys,[1,1,1,1,1,0]))
        scores=dict(zip(self.keys,[5,4,3,2,1,-1]))
        self.s=slates(self.keys,scores)
        self.row=dict(keys=self.keys,pools={'positive':self.keys[:5],'negative':self.keys[1:]},
                      slates={'full':self.s,'positive':slates(self.keys[:5],scores),
                              'negative':slates(self.keys[1:],scores)})

    def test_bounds(self):
        self.assertAlmostEqual(js(.5,.5),0.)
        self.assertAlmostEqual(js(1.,0.),1.)
        self.assertAlmostEqual(share([0,1,1])+share([1,0,0]),1.)
        self.assertIsNone(estimate([0]*3)['ci95'])
        with self.assertRaises(ValueError):
            share([2,0,0])

    def test_pool_specific_ceiling(self):
        self.assertEqual(evaluate(self.row,[],self.gold,'cap')['oracle/both'],.5)
        self.assertEqual(evaluate(self.row,[],self.gold,'full')['oracle/both'],1.)

    def test_order_changes_without_membership_changes(self):
        out=endpoints(slates(list('xyz'),dict(x=1,y=0,z=-1)),dict(x=1,y=1,z=0))
        self.assertEqual(out['flat_span'],0)
        self.assertEqual(out['set_churn'],0)
        self.assertGreater(out['span'],0)

    def test_undo_requires_both_histories_and_correct_stances(self):
        f={'decisions':{'restore':'restore'},'actions':[]}
        for prior in ('positive','negative'):
            methods={'language':['both','both',prior],'stateless':['both']*3}
            f['actions'].append(dict(request='both',prior=prior,methods=methods))
        gold=dict(zip(self.keys,[1,1,1,0,0,0]))
        r=evaluate_reversal(self.row,[f],gold)
        self.assertEqual(r,dict(language=1.,stateless=0.,guess_previous=0.))
        reverse={k:1-v for k,v in gold.items()}
        self.assertEqual(evaluate_reversal(self.row,[f],reverse)['language'],0.)
        f['actions'][0]['methods']['language'][1]='positive'
        self.assertEqual(evaluate_reversal(self.row,[f],gold)['language'],0.)


    def test_controller_recovery_and_invalid_orders(self):
        from branch_score import measure
        gold=dict(zip(self.keys,[1,1,1,0,0,0]))
        row=dict(keys=self.keys,positive=[1,2,3],negative=[6,5,4],current=[1,6,2],arms=[])
        for m in ['dialogue','current','note']:
            priors=['hidden'] if m=='current' else ['positive','negative']
            for prev in priors:
                for a in ('hold','restore'):
                    ref=prev if a=='restore' and prev!='hidden' else 'current'
                    row['arms'].append(dict(mode=m,prior=prev,action=a,valid=True,ids=row[ref]))
        self.assertEqual(measure(row,gold,'dialogue')['paired_exact'],1)
        self.assertEqual(measure(row,gold,'current')['paired'],0)
        row['arms'][1]['ids']=[2,3,1]
        self.assertEqual(measure(row,gold,'dialogue')['paired_exact'],0)
        self.assertEqual(measure(row,gold,'dialogue')['paired'],1)
        row['arms'][1]['valid']=False
        self.assertEqual(measure(row,gold,'dialogue')['paired'],0)


    def test_paired_controller_abstains_and_distinguishes_snapshots(self):
        from branch_score import measure
        gold=dict(zip(self.keys,[1,1,1,0,0,0]))
        r=dict(keys=self.keys,positive=[1,2,3],negative=[4,5,6],current=[1,4,2],
               parsed=dict(hold='hold',restore='restore'),arms=[])
        for m in ['dialogue','current','note','snapshot']:
            for prev in (['hidden'] if m=='current' else ['positive','negative']):
                for a in ('hold','restore'):
                    ref=prev if a=='restore' and prev!='hidden' else 'current'
                    r['arms'].append(dict(mode=m,prior=prev,action=a,valid=True,ids=r[ref]))
        self.assertEqual(measure(r,gold,'guard')['paired'],1)
        self.assertEqual(measure(r,gold,'snapshot')['paired_exact'],1)
        r['parsed']['restore']='positive'
        self.assertEqual(measure(r,gold,'guard')['all_valid'],0)
        self.assertEqual(measure(r,gold,'guard')['paired'],0)


    def test_self_generated_hold_definition_and_missing_prior(self):
        from follow_score import outcome
        gold = dict(zip(self.keys, [1,1,1,0,0,0]))
        row = dict(keys=self.keys, positive=[1,2,3], negative=[4,5,6], current=[1,4,2],
                   parsed=dict(hold='hold', restore='restore'), arms=[])
        for p in ('positive', 'negative'):
            row['arms'].extend([dict(prior=p, action='hold', ids=[2,4,1]),
                                dict(prior=p, action='restore', ids=row[p])])
        result = outcome(row, gold, 'model')
        self.assertFalse(result['joint'])
        self.assertTrue(result['joint_sets'] and result['joint_sides'])
        self.assertTrue(outcome(row, gold, 'known')['joint_exact'])
        row['parsed']['restore'] = 'positive'
        self.assertFalse(outcome(row, gold, 'classify')['joint'])
        row['positive'] = []
        self.assertFalse(outcome(row, gold, 'model')['joint_sets'])
        self.assertFalse(outcome(row, gold, 'known')['joint'])
        row['current'] = []
        self.assertIsNone(outcome(row, gold, 'model')['joint_if_mixed'])


if __name__ == '__main__':
    unittest.main()
