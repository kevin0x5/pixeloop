// Local OCR. Input is an upright, metadata-free preview of the uploaded image.
#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
static NSArray *region(CGRect r) {
    return @[@(r.origin.x), @(1-CGRectGetMaxY(r)), @(r.size.width), @(r.size.height)];
}
// Normalize only temporary search keys. Preserve the user's image and
// spelling. Foundation supplies the transliteration data locally.
static int speechKeys(NSData *data) {
    NSArray *lines=[NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![lines isKindOfClass:NSArray.class] || lines.count>1800) return 2;
    NSMutableArray *keys=[NSMutableArray array];
    for (NSString *line in lines) {
        if (![line isKindOfClass:NSString.class] || line.length>512) return 2;
        NSString *plain=[line stringByApplyingTransform:@"Traditional-Simplified" reverse:NO] ?: line;
        NSString *latin=[plain stringByApplyingTransform:NSStringTransformMandarinToLatin reverse:NO];
        NSString *sound=[latin stringByApplyingTransform:NSStringTransformStripCombiningMarks reverse:NO];
        [keys addObject:@[plain,sound ?: @""]];
    }
    NSData *out=[NSJSONSerialization dataWithJSONObject:keys options:0 error:nil];
    if (!out) return 1;
    fwrite(out.bytes,1,out.length,stdout);
    return 0;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 2 && argc != 3) return 2;
        NSData *data=[NSData dataWithContentsOfFile:[NSString stringWithUTF8String:argv[1]]];
        if (!data) return 1;
        if (argc==3 && strcmp(argv[2],"keys")==0) return speechKeys(data);
        VNImageRequestHandler *reader=[[VNImageRequestHandler alloc] initWithData:data options:@{}];
        VNRecognizeTextRequest *text=[[VNRecognizeTextRequest alloc] init];
        text.recognitionLevel=VNRequestTextRecognitionLevelAccurate;
        text.recognitionLanguages=@[@"zh-Hans", @"en-US"];
        text.usesLanguageCorrection=NO;
        text.minimumTextHeight=0.013;
        VNDetectFaceRectanglesRequest *faces=[VNDetectFaceRectanglesRequest new];
        NSMutableArray *words=[NSMutableArray array], *areas=[NSMutableArray array];
        if (![reader performRequests:@[text,faces] error:nil]) return 1;
        for (VNRecognizedTextObservation *line in text.results) {
            VNRecognizedText *best=[line topCandidates:1].firstObject;
            if (best.confidence>=0.5 && best.string.length && best.string.length<=160)
                [words addObject:@{@"text":best.string,@"box":region(line.boundingBox),@"confidence":@(best.confidence)}];
            if (words.count>=48) break;
        }
        for (VNFaceObservation *face in faces.results) {
            if (face.confidence>=0.65) [areas addObject:region(face.boundingBox)];
            if (areas.count>=12) break;
        }
        NSMutableDictionary *features=[@{@"words":words,@"faces":areas} mutableCopy];
        if (argc==3 && strcmp(argv[2],"photo")==0 && words.count<=3) {
            if (@available(macOS 10.15, *)) {
                // Classify the whole photo. A small date or sign on it should
                // not turn off subject recognition.
                VNClassifyImageRequest *identify=[VNClassifyImageRequest new];
                NSMutableArray *labels=[NSMutableArray array];
                if ([reader performRequests:@[identify] error:nil]) {
                    for (VNClassificationObservation *obj in identify.results) {
                        if (obj.confidence<0.40 || labels.count>=8) break;
                        [labels addObject:@{@"name":obj.identifier,@"confidence":@(obj.confidence)}];
                    }
                    features[@"labels"]=labels;
                    // Keep secondary evidence separate from labels used for
                    // focus and phonetic matching. Reframe ambiguous photos
                    // once. Losing a border must never erase the full view.
                    VNClassificationObservation *top=identify.results.firstObject;
                    if (top && top.confidence<0.84 && top.confidence>=0.04) {
                        VNClassifyImageRequest *detail=[VNClassifyImageRequest new];
                        detail.regionOfInterest=CGRectMake(.09,.09,.82,.82);
                        if ([reader performRequests:@[detail] error:nil]) {
                            NSMutableDictionary *support=[NSMutableDictionary dictionary];
                            NSUInteger rank=0;
                            for (VNClassificationObservation *obj in detail.results) {
                                if (++rank>12 || obj.confidence<0.02) break;
                                support[obj.identifier]=@(obj.confidence);
                            }
                            NSMutableArray *candidates=[NSMutableArray array];
                            rank=0;
                            for (VNClassificationObservation *obj in identify.results) {
                                if (++rank>12 || obj.confidence<0.04) break;
                                if (obj.confidence>=0.40) continue;
                                NSNumber *inner=support[obj.identifier];
                                if (!inner) continue;
                                [candidates addObject:@{@"name":obj.identifier,@"full":@(obj.confidence),
                                    @"inner":inner,@"rank":@(rank),@"peak":@(top.confidence)}];
                            }
                            if (candidates.count) features[@"candidates"]=candidates;
                        }
                    }
                    if (!areas.count && (labels.count || !words.count)) {
                        VNGenerateObjectnessBasedSaliencyImageRequest *focus=[VNGenerateObjectnessBasedSaliencyImageRequest new];
                        if ([reader performRequests:@[focus] error:nil]) {
                            VNSaliencyImageObservation *map=focus.results.firstObject;
                            NSMutableArray *subjects=[NSMutableArray array];
                            for (VNRectangleObservation *object in map.salientObjects) {
                                CGRect box=CGRectIntersection(object.boundingBox,CGRectMake(0,0,1,1));
                                if (!CGRectIsEmpty(box) && box.size.width*box.size.height>=0.018)
                                    [subjects addObject:region(box)];
                            }
                            if (subjects.count && subjects.count<=4) features[@"subjects"]=subjects;
                        }
                    }
                }
            }
        }
        NSData *output=[NSJSONSerialization dataWithJSONObject:features options:0 error:nil];
        if (output) fwrite(output.bytes,1,output.length,stdout);
    }
    return 0;
}
