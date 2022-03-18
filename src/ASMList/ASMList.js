import React, { useEffect } from 'react';
import axios from 'axios';


const ASMList = () => {
    useEffect(async () => {
        let response = await axios.get('https://www.nseindia.com/api/reportASM', { headers: {
            "Access-Control-Allow-Origin": "*"
          }},);
        console.log('response ', response)
    },[])
    return (
        <div>
        
        </div>
    )
}

export default ASMList;
